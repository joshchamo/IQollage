// sidepanel.js

const emptyState = document.getElementById('empty-state');
const segmentsGrid = document.getElementById('segments-grid');
const btnOpenBoard = document.getElementById('btn-open-board');

btnOpenBoard.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'open_moodboard' });
});

function renderSegments(segments) {
    segmentsGrid.innerHTML = '';
    
    if (!segments || segments.length === 0) {
        emptyState.style.display = 'flex';
        segmentsGrid.style.display = 'none';
        return;
    }
    
    emptyState.style.display = 'none';
    segmentsGrid.style.display = 'flex';
    
    segments.forEach((dataUrl, index) => {
        const item = document.createElement('div');
        item.className = 'segment-item';
        
        const imgContainer = document.createElement('div');
        imgContainer.className = 'segment-image-container';
        
        const img = document.createElement('img');
        img.className = 'segment-image';
        img.src = dataUrl;
        imgContainer.appendChild(img);
        img.draggable = true;
        
        img.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', dataUrl);
            // Ensure moodboard is open when we start dragging
            chrome.runtime.sendMessage({ action: 'open_moodboard' });
        });
        
        // Add to moodboard when clicked
        imgContainer.addEventListener('click', () => {
            // Tell background to make sure moodboard is open
            chrome.runtime.sendMessage({ action: 'open_moodboard' });
            
            // Give it a brief moment to inject and initialize if it wasn't open
            setTimeout(() => {
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs[0]) {
                        chrome.tabs.sendMessage(tabs[0].id, {
                            action: 'add_to_moodboard',
                            src: dataUrl
                        }).catch(() => {});
                    }
                });
            }, 150);
        });
        
        const actions = document.createElement('div');
        actions.className = 'segment-actions';
        
        const btnDownload = document.createElement('button');
        btnDownload.className = 'btn btn-download';
        btnDownload.innerHTML = '⬇️ Download';
        btnDownload.onclick = () => {
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = `segment-${Date.now()}.png`;
            a.click();
        };
        
        const btnDelete = document.createElement('button');
        btnDelete.className = 'btn btn-delete';
        btnDelete.innerHTML = '🗑️ Delete';
        btnDelete.onclick = async () => {
            const result = await chrome.storage.local.get('segments');
            let updatedSegments = result.segments || [];
            updatedSegments.splice(index, 1);
            await chrome.storage.local.set({ segments: updatedSegments });
            renderSegments(updatedSegments);
        };
        
        actions.appendChild(btnDownload);
        actions.appendChild(btnDelete);
        
        item.appendChild(imgContainer);
        item.appendChild(actions);
        
        segmentsGrid.appendChild(item);
    });
}

// Initial load
chrome.storage.local.get('segments', (result) => {
    renderSegments(result.segments || []);
});

// Listen for updates from the content/iframe scripts
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.segments) {
        renderSegments(changes.segments.newValue || []);
    }
});
