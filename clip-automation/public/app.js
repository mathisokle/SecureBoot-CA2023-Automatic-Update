const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'content-type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s ?? '';
  return d.innerHTML;
}

// ---------- Tabs ----------
$$('.tab').forEach((btn) =>
  btn.addEventListener('click', () => {
    $$('.tab').forEach((b) => b.classList.toggle('active', b === btn));
    $$('.panel').forEach((p) => p.classList.add('hidden'));
    $(`#tab-${btn.dataset.tab}`).classList.remove('hidden');
    refresh();
  })
);

$('#run-now').addEventListener('click', async () => {
  try {
    await api('/run-cycle', { method: 'POST' });
    toast('Pipeline cycle started — checking channels for new uploads…');
  } catch (e) { toast(e.message); }
});

// ---------- Campaigns ----------
async function loadCampaigns() {
  const campaigns = await api('/campaigns');
  $('#campaign-list').innerHTML = campaigns.length
    ? campaigns.map((c) => {
        const platforms = JSON.parse(c.platforms || '[]').join(', ') || 'none';
        return `<div class="card">
          <h3>${esc(c.name)}</h3>
          <span class="badge ${c.status}">${c.status}</span>
          <div class="meta">${c.source_type === 'channel' ? '📡 Channel watch' : '🎞 Single video'} · ${esc(c.source_url)}</div>
          <div class="meta">→ ${esc(platforms)} · ${c.clips_per_video} clips/video · ${c.min_clip_seconds}-${c.max_clip_seconds}s · ${c.auto_publish ? '⚡ auto-publish' : '👀 manual review'}</div>
          <div class="stats">
            <span>🎬 ${c.video_count} videos</span>
            <span>✂️ ${c.clip_count} clips</span>
            <span>🚀 ${c.published_count} published</span>
          </div>
          <div class="actions">
            <button data-act="toggle" data-id="${c.id}" data-status="${c.status}">${c.status === 'active' ? 'Pause' : 'Resume'}</button>
            <button data-act="delete" data-id="${c.id}">Delete</button>
          </div>
        </div>`;
      }).join('')
    : '<p class="note">No campaigns yet. Create one to start automating clips.</p>';

  $('#campaign-list').querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        if (b.dataset.act === 'delete') {
          if (!confirm('Delete this campaign and all its clips?')) return;
          await api(`/campaigns/${b.dataset.id}`, { method: 'DELETE' });
        } else {
          await api(`/campaigns/${b.dataset.id}`, {
            method: 'PATCH',
            body: { status: b.dataset.status === 'active' ? 'paused' : 'active' },
          });
        }
        loadCampaigns();
      } catch (e) { toast(e.message); }
    })
  );
}

$('#new-campaign').addEventListener('click', () => $('#campaign-dialog').showModal());
$('#cancel-campaign').addEventListener('click', () => $('#campaign-dialog').close());
$('#campaign-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const platforms = ['youtube', 'instagram', 'tiktok'].filter((p) => f.get(`p_${p}`));
  try {
    await api('/campaigns', {
      method: 'POST',
      body: {
        name: f.get('name'),
        source_type: f.get('source_type'),
        source_url: f.get('source_url'),
        platforms,
        clips_per_video: f.get('clips_per_video'),
        min_clip_seconds: f.get('min_clip_seconds'),
        max_clip_seconds: f.get('max_clip_seconds'),
        style_prompt: f.get('style_prompt'),
        auto_publish: Boolean(f.get('auto_publish')),
      },
    });
    $('#campaign-dialog').close();
    e.target.reset();
    toast('Campaign created — it will be scanned on the next cycle (or press "Run cycle now")');
    loadCampaigns();
  } catch (err) { toast(err.message); }
});

// ---------- Clips ----------
async function loadClips() {
  const status = $('#clip-filter').value;
  const clips = await api(`/clips${status ? `?status=${status}` : ''}`);
  $('#clip-list').innerHTML = clips.length
    ? clips.map((k) => {
        const meta = JSON.parse(k.metadata || '{}');
        const dur = Math.round(k.end_seconds - k.start_seconds);
        return `<div class="card">
          ${k.file_path ? `<video controls preload="metadata" src="/media/clips/${k.id}/clip.mp4"></video>` : ''}
          <h3>${esc(k.title)}</h3>
          <span class="badge ${k.status}">${k.status}</span>
          <div class="meta">${esc(k.campaign_name)} · from “${esc(k.video_title || k.youtube_id)}”</div>
          <div class="meta">⏱ ${dur}s (${k.start_seconds.toFixed(0)}s–${k.end_seconds.toFixed(0)}s) · 🔥 virality ${k.virality_score ?? '–'}/100</div>
          ${k.hook ? `<div class="meta">🪝 ${esc(k.hook)}</div>` : ''}
          ${meta.youtube ? `<div class="meta">▶️ ${esc(meta.youtube.title)}</div>` : ''}
          ${k.error ? `<div class="meta" style="color:var(--err)">${esc(k.error)}</div>` : ''}
          <div class="actions">
            ${k.status === 'rendered' ? `
              <button class="primary" data-act="approve" data-id="${k.id}">✓ Approve & publish</button>
              <button data-act="reject" data-id="${k.id}">✕ Reject</button>` : ''}
          </div>
        </div>`;
      }).join('')
    : '<p class="note">No clips here yet.</p>';

  $('#clip-list').querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/clips/${b.dataset.id}/${b.dataset.act}`, { method: 'POST' });
        toast(b.dataset.act === 'approve' ? 'Clip approved — uploads queued' : 'Clip rejected');
        loadClips();
      } catch (e) { toast(e.message); }
    })
  );
}
$('#clip-filter').addEventListener('change', loadClips);

// ---------- Uploads ----------
async function loadUploads() {
  const uploads = await api('/uploads');
  $('#upload-table tbody').innerHTML = uploads.length
    ? uploads.map((u) => `<tr>
        <td>${esc(u.clip_title)}</td>
        <td>${esc(u.platform)}</td>
        <td><span class="badge ${u.status}">${u.status}</span>${u.error ? `<div class="note">${esc(u.error)}</div>` : ''}</td>
        <td>${u.remote_url ? `<a href="${esc(u.remote_url)}" target="_blank" style="color:var(--accent)">open ↗</a>` : '–'}</td>
        <td class="note">${esc(u.published_at || u.created_at)}</td>
        <td>${u.status === 'error' ? `<button data-id="${u.id}">Retry</button>` : ''}</td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="note">No uploads yet.</td></tr>';

  $('#upload-table').querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', async () => {
      await api(`/uploads/${b.dataset.id}/retry`, { method: 'POST' });
      toast('Upload re-queued');
      loadUploads();
    })
  );
}

// ---------- Settings ----------
async function loadSettings() {
  const s = await api('/settings');
  $('#anthropic-note').innerHTML = s.ai_configured
    ? `✅ AI provider configured: <b>${esc(s.ai_provider)}</b>`
    : `⚠️ <b>AI provider not configured</b> (${esc(s.ai_provider)}). Set LLM_PROVIDER / LLM_MODEL and the matching API key in the server environment — see README.`;
  const form = $('#settings-form');
  for (const el of form.elements) {
    if (el.name && s[el.name] !== undefined) el.value = s[el.name];
  }
}

$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {};
  for (const el of e.target.elements) {
    if (el.name) body[el.name] = el.value;
  }
  try {
    await api('/settings', { method: 'POST', body });
    toast('Settings saved');
    loadSettings();
  } catch (err) { toast(err.message); }
});

// ---------- Refresh loop ----------
function refresh() {
  const active = $('.tab.active').dataset.tab;
  if (active === 'campaigns') loadCampaigns();
  if (active === 'clips') loadClips();
  if (active === 'uploads') loadUploads();
  if (active === 'settings') loadSettings();
}
setInterval(refresh, 15000);
refresh();
