from pydantic import BaseModel
from typing import Optional

class DownloadRequest(BaseModel):
    url: str
    video_format_id: Optional[str] = None
    audio_format_id: Optional[str] = None