from fastapi import FastAPI, BackgroundTasks, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
import urllib.parse
import asyncio
import uuid
import time
import os

from models.schemas import DownloadRequest
from services.youtube import Youtube

yt = Youtube()

@asynccontextmanager
async def lifespan(app: FastAPI):
    asyncio.create_task(yt.cleanup_loop())
    yield

app = FastAPI(lifespan=lifespan)

app.mount("/static", StaticFiles(directory="frontend"), name="static")

@app.get("/")
def home():
    return FileResponse("frontend/index.html") 

@app.post('/api/info')
def api_video_info(request: DownloadRequest):
    return yt.get_video_info(request.url)

@app.post('/api/download')
def start_download(request: DownloadRequest, bg_tasks: BackgroundTasks):
    task_id = str(uuid.uuid4())
    
    yt.DOWNLOAD_STATE[task_id] = {
        "status": "starting", 
        "percent": "0",
        "updated_at": time.time()
    }
    
    bg_tasks.add_task(yt.process_download, request, task_id)
    
    return {"message": "Download gestartet", "task_id": task_id}

@app.get('/api/file/{task_id}')
def get_downloaded_file(task_id: str):
    folder_path = f"downloads/{task_id}"
    
    if not os.path.exists(folder_path):
        raise HTTPException(status_code=404, detail="Datei nicht gefunden oder bereits gelöscht.")
        
    files = os.listdir(folder_path)
    if not files:
        raise HTTPException(status_code=404, detail="Ordner ist leer.")
        
    file_name = files[0]
    file_path = os.path.join(folder_path, file_name)
    
    encoded_name = urllib.parse.quote(file_name)
    
    return FileResponse(
        path=file_path, 
        filename=file_name, 
        media_type='application/octet-stream',
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}"}
    )

@app.websocket("/ws/progress/{task_id}")
async def progress_websocket(websocket: WebSocket, task_id: str):
    await websocket.accept()
    try:
        while True:
            state = yt.DOWNLOAD_STATE.get(task_id, {"status": "not_found"})
            await websocket.send_json(state)

            if state["status"] in ["finished", "error", "not_found"]:
                break

            await asyncio.sleep(0.5)

    except WebSocketDisconnect:
        print(f"Client für Task {task_id} hat die Verbindung getrennt.")