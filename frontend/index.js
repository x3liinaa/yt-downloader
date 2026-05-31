const urlInput = document.getElementById('url-input');
const btnVideo = document.getElementById('btn-video');
const btnAudio = document.getElementById('btn-audio');
const btnDownload = document.getElementById('btn-download');
const errorMessage = document.getElementById('error-message');

const queueToggle = document.getElementById('queue-toggle');
const queueDropdown = document.getElementById('queue-dropdown');
const queueList = document.getElementById('queue-list');
const emptyQueue = document.getElementById('empty-queue');
const queueBadge = document.getElementById('queue-badge');
const clearQueueBtn = document.getElementById('clear-queue');

let currentFormat = 'video';

btnVideo.addEventListener('click', () => {
    currentFormat = 'video';
    btnVideo.classList.add('active');
    btnAudio.classList.remove('active');
});

btnAudio.addEventListener('click', () => {
    currentFormat = 'audio';
    btnAudio.classList.add('active');
    btnVideo.classList.remove('active');
});

queueToggle.addEventListener('click', () => {
    queueDropdown.style.display = queueDropdown.style.display === 'flex' ? 'none' : 'flex';
});

document.addEventListener('click', (e) => {
    if (!queueToggle.contains(e.target) && !queueDropdown.contains(e.target)) {
        queueDropdown.style.display = 'none';
    }
});

clearQueueBtn.addEventListener('click', () => {
    const items = queueList.querySelectorAll('.queue-item');
    items.forEach(item => {
        if(item.dataset.status === 'done' || item.dataset.status === 'error') {
            item.remove();
        }
    });
    if (queueList.querySelectorAll('.queue-item').length === 0) {
        emptyQueue.style.display = 'block';
        queueBadge.style.display = 'none';
    }
});

function showError(msg) {
    errorMessage.innerText = msg;
    errorMessage.style.display = 'block';
    setTimeout(() => errorMessage.style.display = 'none', 5000);
}

btnDownload.addEventListener('click', startProcess);
urlInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') startProcess(); });

async function startProcess() {
    const url = urlInput.value.trim();
    if (!url) return;

    errorMessage.style.display = 'none';
    btnDownload.disabled = true;
    btnDownload.innerHTML = '<i class="ph-bold ph-spinner-gap" style="animation: spin 1s linear infinite;"></i> fetching...';

    try {
        const infoRes = await fetch('/api/info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: url })
        });
        if (!infoRes.ok) throw new Error("invalid link or unsupported platform.");
        const infoData = await infoRes.json();
        const videoTitle = infoData.title || url;

        const dlPayload = { 
            url: url,
            video_format_id: currentFormat === 'video' ? 'best' : null,
            audio_format_id: currentFormat === 'audio' ? 'bestaudio' : null
        };
        
        const dlRes = await fetch('/api/download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(dlPayload)
        });
        
        if (!dlRes.ok) throw new Error("server rejected the request.");
        const dlData = await dlRes.json();
        
        addQueueItem(dlData.task_id, videoTitle, currentFormat);
        urlInput.value = '';
        queueDropdown.style.display = 'flex';
        
        connectWebSocket(dlData.task_id);

    } catch (err) {
        showError(err.message);
    } finally {
        btnDownload.disabled = false;
        btnDownload.innerHTML = '<i class="ph-bold ph-download-simple"></i> grab it!';
    }
}

function addQueueItem(taskId, title, format) {
    emptyQueue.style.display = 'none';
    queueBadge.style.display = 'block';
    
    const icon = format === 'video' ? 'ph-film-strip' : 'ph-music-notes';
    
    const item = document.createElement('div');
    item.id = `task-${taskId}`;
    item.className = "queue-item";
    item.dataset.status = 'active';
    
    item.innerHTML = `
        <div style="display: flex; align-items: center; gap: 8px;">
            <i class="ph-fill ${icon}" style="color: var(--primary);"></i>
            <span class="queue-title" title="${title}">${title}</span>
        </div>
        <div class="queue-progress-bg">
            <div id="bar-${taskId}" class="queue-progress-fill"></div>
        </div>
        <div class="queue-status-row">
            <span id="status-${taskId}" style="display: flex; align-items: center; gap: 4px;">
                <i class="ph-bold ph-spinner-gap" style="animation: spin 1s linear infinite;"></i> starting...
            </span>
            <span id="speed-${taskId}"></span>
        </div>
    `;
    queueList.prepend(item);
}

function connectWebSocket(taskId) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/progress/${taskId}`;
    
    const ws = new WebSocket(wsUrl);
    const itemContainer = document.getElementById(`task-${taskId}`);
    const bar = document.getElementById(`bar-${taskId}`);
    const statusTxt = document.getElementById(`status-${taskId}`);
    const speedTxt = document.getElementById(`speed-${taskId}`);

    ws.onmessage = (event) => {
        const state = JSON.parse(event.data);
        
        if (state.status === "downloading") {
            bar.style.width = state.percent + '%';
            statusTxt.innerHTML = `downloading: ${state.percent}%`;
            speedTxt.innerText = state.speed;
        } 
        else if (state.status === "processing") {
            bar.style.width = '100%';
            bar.style.background = '#80b3ff';
            statusTxt.innerHTML = `<i class="ph-bold ph-magic-wand"></i> processing...`;
            speedTxt.innerText = "";
        }
        else if (state.status === "finished") {
            bar.style.background = '#80ffbf';
            statusTxt.innerHTML = `<i class="ph-bold ph-check" style="color: #80ffbf"></i> done`;
            itemContainer.dataset.status = 'done';
            itemContainer.style.borderColor = 'rgba(128, 255, 191, 0.2)';
            ws.close();
            
            window.location.href = `/api/file/${taskId}`;
        }
        else if (state.status === "error") {
            bar.style.background = '#ff8080';
            statusTxt.innerHTML = `<i class="ph-bold ph-warning" style="color: #ff8080"></i> error`;
            itemContainer.dataset.status = 'error';
            itemContainer.style.borderColor = 'rgba(255, 128, 128, 0.2)';
            ws.close();
        }
    };
}

// I know these are german quotes for an english website but IDC
const quotes = [
  "Kunst ist ein Angebot - Henry A. aus Bochum",
  "Eine gute Zeit sollte man teilen. Und nicht einteilen.",
  "Mauern trennen. Papers verbinden.",
  "Wer zu viel durchdreht, dreht zu wenig.",
  "Ich sehe für dich eine nebelige Zukunft. Weiter so.",
  "Faulheit ist die Kunst, sich auszuruhen, bevor man müde wird.",
  "Der wahre Genuss beginnt immer dann, wenn die Zeit egal ist.",
  "Um Kreativität zu entfalten, muss ich sie zuerst zusammenkleben.",
  "Man sollte keine Dummheit zweimal begehen, die Auswahl ist schließlich groß genug.",
  "Schlechte Witze, gute Zeiten. Zeit vergeht, Erinnerungen bleiben.",
  "Tief durchatmen ist manchmal der beste Tipp.",
  "Ich hab schon wieder FOMO. Fear of missing Ott.",
  "Entschuldigung - hast du ein Pape für mich?",
  "Ist das grüne Pape zu sehen, wird es bald zu Ende gehen.",
  "Hätte ich gewusst, dass ich so lange leben werde, hätte ich besser auf mich aufgepasst."
];

document.getElementById('gizeh-quote').innerText = quotes[Math.floor(Math.random() * quotes.length)];