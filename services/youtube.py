from models.schemas import DownloadRequest
import asyncio
import yt_dlp
import shutil
import time
import os

def get_base_opts():
    opts = {
        'noplaylist': True,
        'extractor_args': {'youtube': ['player_client=android', 'player_skip=webpage']}
    }
    #if os.path.exists("cookies.txt"):
    #    opts['cookiefile'] = 'cookies.txt'
        
    return opts

class OptBuilder:
    def __init__(self):
        self._opts = get_base_opts()
        self._opts['progress_hooks'] = []
        
    def apply_request(self, request: DownloadRequest, task_id: str):
        self._opts['outtmpl'] = f'downloads/{task_id}/%(title)s.%(ext)s'

        if request.video_format_id and request.audio_format_id:
            self._opts['format'] = f"{request.video_format_id}+{request.audio_format_id}"
            self._opts['merge_output_format'] = 'mp4'

        elif request.video_format_id:
            self._opts['format'] = request.video_format_id

        elif request.audio_format_id:
            self._opts['format'] = request.audio_format_id
            self._opts['postprocessors'] = [{
                'key': 'FFmpegExtractAudio',
                'preferredcodec': 'mp3',
                'preferredquality': '192',
            }]

        else:
            self._opts['format'] = 'best'
            
        return self

    def add_hook(self, hook_function):
        self._opts['progress_hooks'].append(hook_function)
        return self

    def build(self) -> dict:
        return self._opts

class Youtube:
    def __init__(self):
        self.DOWNLOAD_STATE = {}

    def get_video_info(self, url: str):
        opts = get_base_opts()
        opts['extract_flat'] = False
        
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
            
            available_video = []
            available_audio = []
            
            seen_resolutions = set()
            allowed_res = [144, 240, 360, 480, 720, 1080, 1440, 2160]

            for f in info.get('formats', []):
                ext = f.get('ext')
                vcodec = f.get('vcodec')
                acodec = f.get('acodec')
                format_id = f.get('format_id')
                
                if ext == 'webm':
                    continue

                if vcodec == 'none' and acodec != 'none':
                    abr = f.get('abr', 0)
                    if abr > 0:
                        bitrate = round(abr)
                        available_audio.append({
                            "format_id": format_id,
                            "ext": "mp3",
                            "quality": f"{bitrate} kbps",
                        })
                        
                elif vcodec != 'none' and ext == 'mp4':
                    res = f.get('height')
                    
                    if res in allowed_res and res not in seen_resolutions:
                        seen_resolutions.add(res)
                        available_video.append({
                            "format_id": format_id,
                            "ext": "mp4",
                            "resolution": res,
                            "fps": f.get('fps', 30)
                        })

            available_video.sort(key=lambda x: x['resolution'], reverse=True)

            return {
                "title": info.get("title"),
                "thumbnail": info.get("thumbnail"),
                "channel": info.get("uploader"),
                "videos": available_video,
                "audios": available_audio
            }

    def process_download(self, request: DownloadRequest, task_id: str):
        def progress_hook(d):
            if d['status'] == 'downloading':
                self.DOWNLOAD_STATE[task_id] = {
                    "status": "downloading",
                    "percent": d.get('_percent_str', '0%').strip().replace('%', ''),
                    "speed": d.get('_speed_str', 'N/A').strip(),
                    "updated_at": time.time()
                }
            elif d['status'] == 'finished':
                self.DOWNLOAD_STATE[task_id] = {
                    "status": "processing", 
                    "percent": "100", 
                    "speed": "0",
                    "updated_at": time.time()
                }

        builder = OptBuilder()
        builder.apply_request(request, task_id)
        builder.add_hook(progress_hook)

        try:
            with yt_dlp.YoutubeDL(builder.build()) as ydl:
                ydl.download([request.url])
                
            self.DOWNLOAD_STATE[task_id] = {
                "status": "finished", 
                "percent": "100", 
                "speed": "0",
                "updated_at": time.time()
            }
            
        except Exception as e:
            print(f"[FEHLER] Task {task_id}: {str(e)}")
            self.DOWNLOAD_STATE[task_id] = {
                "status": "error", 
                "error": str(e),
                "updated_at": time.time()
            }

    async def cleanup_loop(self, max_age_seconds=3600):
        while True:
            await asyncio.sleep(600)
            current_time = time.time()
            keys_to_delete = []
            
            for task_id, state in self.DOWNLOAD_STATE.items():
                if state.get("status") in ["finished", "error"]:
                    last_update = state.get("updated_at", current_time)
                    if (current_time - last_update) > max_age_seconds:
                        keys_to_delete.append(task_id)
            
            for key in keys_to_delete:
                del self.DOWNLOAD_STATE[key]
                folder_path = f"downloads/{key}"
                if os.path.exists(folder_path):
                    shutil.rmtree(folder_path)
                    print(f"[Cleanup] Datei und Ordner für Task {key} gelöscht.")