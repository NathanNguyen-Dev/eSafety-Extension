import os
import json
from typing import List, Optional
from fastapi import FastAPI, HTTPException, Header, Depends
from pydantic import BaseModel
from supabase import create_client, Client
from openai import OpenAI
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Configuration
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

if not SUPABASE_URL or not SUPABASE_KEY or not OPENAI_API_KEY:
    print("Warning: Missing environment variables. Please check .env file.")

# Initialize Clients
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY) if SUPABASE_URL and SUPABASE_KEY else None
openai_client = OpenAI(api_key=OPENAI_API_KEY) if OPENAI_API_KEY else None

app = FastAPI()

# Data Models
class Message(BaseModel):
    sender: str
    text: str
    timestamp: str

class AnalyzeRequest(BaseModel):
    partner_id: str
    messages: List[Message]

class AnalyzeResponse(BaseModel):
    status: str
    new_risk: int
    alert: bool
    reason: str

# Helper: Verify Supabase JWT
async def verify_token(authorization: str = Header(None)):
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization Header")
    
    token = authorization.replace("Bearer ", "")
    try:
        user = supabase.auth.get_user(token)
        if not user:
             raise HTTPException(status_code=401, detail="Invalid Token")
        return user.user.id
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Auth Error: {str(e)}")

@app.post("/analyze_chunk", response_model=AnalyzeResponse)
async def analyze_chunk(request: AnalyzeRequest, user_id: str = Depends(verify_token)):
    if not openai_client or not supabase:
        raise HTTPException(status_code=500, detail="Server misconfigured (Missing API Keys)")

    # 1. Retrieve Current State
    try:
        response = supabase.table("active_relationships").select("*").eq("user_id", user_id).eq("partner_id", request.partner_id).execute()
        current_state = response.data[0] if response.data else None
    except Exception as e:
        print(f"DB Error: {e}")
        current_state = None

    # Default State
    summary = current_state["summary"] if current_state else "No prior history."
    current_risk = current_state["risk_score"] if current_state else 0
    
    # 2. Construct Prompt
    transcript_text = "\n".join([f"{m.timestamp} - {m.sender}: {m.text}" for m in request.messages])
    
    system_prompt = """
    You are an expert safety analyst detecting online grooming.
    You analyze chat logs in chunks. You maintain a persistent state of the relationship.
    
    Risk Levels:
    0-20: Safe/Neutral
    21-50: Suspicious (Secrecy, over-sharing)
    51-75: High Risk (Isolation, love-bombing)
    76-100: Critical (Sexualization, meeting requests, threats)
    
    Output JSON:
    {
        "new_risk_score": int,
        "updated_summary": "concise summary of relationship evolution including this chunk",
        "relationship_stage": "string",
        "reasoning": "why the score changed",
        "alert": boolean (true if score > 75)
    }
    """
    
    user_prompt = f"""
    Current Summary: {summary}
    Current Risk Score: {current_risk}
    
    New Transcript Chunk:
    {transcript_text}
    
    Analyze and update the state.
    """

    # 3. Call OpenAI
    try:
        completion = openai_client.chat.completions.create(
            model="gpt-4o",
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            response_format={"type": "json_object"}
        )
        result_json = json.loads(completion.choices[0].message.content)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI Error: {str(e)}")

    # 4. Update Database
    new_risk = result_json.get("new_risk_score", current_risk)
    new_summary = result_json.get("updated_summary", summary)
    stage = result_json.get("relationship_stage", "Unknown")
    reasoning = result_json.get("reasoning", "")
    alert = result_json.get("alert", False)

    # Upsert Active Relationship
    upsert_data = {
        "user_id": user_id,
        "partner_id": request.partner_id,
        "summary": new_summary,
        "risk_score": new_risk,
        "stage": stage,
        "updated_at": "now()"
    }
    # Note: We need the ID if it exists to update, but upsert on (user_id, partner_id) unique constraint handles it if configured.
    # Supabase upsert requires the conflict columns to be specified if not PK.
    try:
        supabase.table("active_relationships").upsert(upsert_data, on_conflict="user_id, partner_id").execute()
        
        # Get the relationship ID for history
        # (Optimized: In a real app we might return it from upsert or cache it, here we query again or trust the flow)
        rel_resp = supabase.table("active_relationships").select("id").eq("user_id", user_id).eq("partner_id", request.partner_id).execute()
        if rel_resp.data:
            rel_id = rel_resp.data[0]["id"]
            # Insert History
            supabase.table("relationship_history").insert({
                "relationship_id": rel_id,
                "risk_score": new_risk,
                "reasoning": reasoning
            }).execute()
            
    except Exception as e:
        print(f"DB Update Error: {e}")
        # We don't fail the request if DB logging fails, but we should log it.

    return AnalyzeResponse(
        status="success",
        new_risk=new_risk,
        alert=alert,
        reason=reasoning
    )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
