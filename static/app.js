(function () {
  const API = '/api';
  let currentTaskUuid = null;
  let currentTrainingId = null;
  let currentModelUuid = null;
  let currentProjectUuid = null;

  // 主题：从 localStorage 读取，默认 light（新拟态亮色）
  function getTheme() {
    return localStorage.getItem('theme') || 'light';
  }
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }
  function initTheme() {
    setTheme(getTheme());
  }
  on(document.getElementById('themeToggle'), 'click', function () {
    setTheme(getTheme() === 'dark' ? 'light' : 'dark');
  });

  const pageTitles = {
    analysis: '数据分析',
    training: '模型训练',
    models: '我的模型',
    knowledge: '知识库',
    agent: '智能助手'
  };

  function qs(sel, el = document) { return el.querySelector(sel); }
  function qsAll(sel, el = document) { return el.querySelectorAll(sel); }
  function on(el, ev, fn) { el && el.addEventListener(ev, fn); }

  function showPage(pageId) {
    qsAll('.page-section').forEach(s => s.classList.remove('active'));
    qsAll('.nav-item').forEach(n => n.classList.remove('active'));
    const section = document.getElementById('section-' + pageId);
    const nav = document.querySelector('.nav-item[data-page="' + pageId + '"]');
    if (section) section.classList.add('active');
    if (nav) nav.classList.add('active');
    document.getElementById('pageTitle').textContent = pageTitles[pageId] || pageId;
    if (pageId === 'analysis') loadAnalysisCards();
    if (pageId === 'training') loadTaskList();
    if (pageId === 'models' && !currentModelUuid) loadModels();
    if (pageId === 'knowledge' && !currentProjectUuid) loadProjects();
  }

  async function fetchJson(url, opts = {}) {
    const r = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      ...opts
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error(t || r.statusText);
    }
    return r.json();
  }

  // ---------- 数据分析（横向卡片：左图+标题，右内容） ----------
  async function loadAnalysisCards() {
    try {
      const cards = await fetchJson(API + '/analysis/cards');
      const grid = document.getElementById('analysisCardsGrid');
      const empty = document.getElementById('analysisEmpty');
      grid.innerHTML = '';
      if (!cards || cards.length === 0) {
        empty.classList.remove('hidden');
        return;
      }
      empty.classList.add('hidden');
      cards.forEach(c => {
        const card = document.createElement('div');
        card.className = 'analysis-card-h';
        const imgBlock = c.image_url
          ? `<div class="card-image-wrap card-image-wrap--clickable" data-src="${escapeHtml(c.image_url)}" data-title="${escapeHtml(c.title)}" title="点击查看大图"><img class="card-image" src="${c.image_url}" alt=""></div>`
          : '<div class="card-image-wrap"><div class="card-image-placeholder">暂无图片</div></div>';
        card.innerHTML = `
          <div class="card-left">
            ${imgBlock}
            <div class="card-title-wrap">
              <h3 class="card-title">${escapeHtml(c.title)}</h3>
            </div>
          </div>
          <div class="card-right">
            ${c.caption ? `<p class="card-caption">${escapeHtml(c.caption)}</p>` : ''}
            <div class="card-analysis">${c.analysis ? escapeHtml(c.analysis) : '<span class="text-muted">暂无分析内容</span>'}</div>
            <div class="card-actions">
              <button type="button" class="btn btn-secondary btn-edit-card" data-id="${c.id}">编辑</button>
              <button type="button" class="btn btn-ghost btn-delete-card" data-id="${c.id}">删除</button>
            </div>
          </div>
        `;
        grid.appendChild(card);
      });
      qsAll('.btn-edit-card').forEach(btn => on(btn, 'click', () => openCardModal(btn.dataset.id)));
      qsAll('.btn-delete-card').forEach(btn => on(btn, 'click', () => deleteCard(btn.dataset.id)));
      qsAll('.card-image-wrap--clickable').forEach(wrap => {
        on(wrap, 'click', () => openImageViewer(wrap.dataset.src, wrap.dataset.title || ''));
      });
    } catch (e) {
      console.error(e);
      document.getElementById('analysisCardsGrid').innerHTML = '<p class="empty-state">加载失败：' + escapeHtml(e.message) + '</p>';
    }
  }

  function escapeHtml(s) {
    if (s == null) return '';
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  function openImageViewer(src, title) {
    if (!src) return;
    const modal = document.getElementById('imageViewerModal');
    const img = document.getElementById('imageViewerImg');
    const titleEl = document.getElementById('imageViewerTitle');
    img.src = src;
    titleEl.textContent = title || '';
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeImageViewer() {
    document.getElementById('imageViewerModal').classList.add('hidden');
    document.body.style.overflow = '';
  }

  on(document.getElementById('imageViewerClose'), 'click', closeImageViewer);
  const viewerBackdrop = document.querySelector('#imageViewerModal .image-viewer-backdrop');
  if (viewerBackdrop) on(viewerBackdrop, 'click', closeImageViewer);
  on(document, 'keydown', function (e) {
    if (e.key === 'Escape' && !document.getElementById('imageViewerModal').classList.contains('hidden')) closeImageViewer();
  });

  function openCardModal(cardId) {
    const modal = document.getElementById('cardModal');
    document.getElementById('cardModalTitle').textContent = cardId ? '编辑分析卡片' : '新建分析卡片';
    document.getElementById('cardId').value = cardId || '';
    document.getElementById('cardTitle').value = '';
    document.getElementById('cardCaption').value = '';
    document.getElementById('cardImageUrl').textContent = '';
    document.getElementById('cardAnalysis').value = '';
    if (cardId) {
      fetchJson(API + '/analysis/cards').then(cards => {
        const c = cards.find(x => x.id === cardId);
        if (c) {
          document.getElementById('cardTitle').value = c.title;
          document.getElementById('cardCaption').value = c.caption || '';
          document.getElementById('cardImageUrl').textContent = c.image_url || '';
          document.getElementById('cardAnalysis').value = c.analysis || '';
        }
      });
    }
    modal.classList.remove('hidden');
  }

  async function saveCard() {
    const cardId = document.getElementById('cardId').value;
    const title = document.getElementById('cardTitle').value.trim();
    if (!title) { alert('请输入标题'); return; }
    const caption = document.getElementById('cardCaption').value.trim();
    const image_url = document.getElementById('cardImageUrl').textContent.trim();
    const analysis = document.getElementById('cardAnalysis').value.trim();
    try {
      if (cardId) {
        await fetch(API + '/analysis/cards/' + cardId, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, caption, image_url, analysis })
        });
      } else {
        await fetch(API + '/analysis/cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, caption, image_url, analysis })
        });
      }
      document.getElementById('cardModal').classList.add('hidden');
      loadAnalysisCards();
    } catch (e) {
      alert('保存失败：' + e.message);
    }
  }

  async function deleteCard(id) {
    if (!confirm('确定删除该卡片？')) return;
    try {
      await fetch(API + '/analysis/cards/' + id, { method: 'DELETE' });
      loadAnalysisCards();
    } catch (e) {
      alert('删除失败：' + e.message);
    }
  }

  on(document.getElementById('cardImage'), 'change', async function () {
    const file = this.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const r = await fetch(API + '/analysis/upload-image', { method: 'POST', body: fd });
    const data = await r.json();
    if (data.image_url) document.getElementById('cardImageUrl').textContent = data.image_url;
  });

  on(document.getElementById('btnNewCard'), 'click', () => openCardModal(null));
  on(document.getElementById('cardModalClose'), 'click', () => document.getElementById('cardModal').classList.add('hidden'));
  on(document.getElementById('cardModalCancel'), 'click', () => document.getElementById('cardModal').classList.add('hidden'));
  on(document.getElementById('cardModalSave'), 'click', saveCard);
  on(qs('.modal-backdrop', document.getElementById('cardModal')), 'click', () => document.getElementById('cardModal').classList.add('hidden'));

  // ---------- 模型训练 ----------
  const uploadZone = document.getElementById('uploadZone');
  const dataFile = document.getElementById('dataFile');

  function handleDataFile(file) {
    if (!file || (!file.name.endsWith('.csv') && !file.name.endsWith('.xlsx') && !file.name.endsWith('.xls'))) return;
    const fd = new FormData();
    fd.append('file', file);
    fetch(API + '/training/upload-data', { method: 'POST', body: fd })
      .then(r => r.json())
      .then(data => {
        currentTaskUuid = data.task_uuid;
        document.getElementById('dataPreview').classList.remove('hidden');
        document.getElementById('previewTaskId').textContent = data.task_uuid;
        document.getElementById('previewRowCount').textContent = data.row_count;
        const table = document.getElementById('previewTable');
        const cols = data.columns || [];
        let html = '<thead><tr>' + cols.map(c => '<th>' + escapeHtml(c) + '</th>').join('') + '</tr></thead><tbody>';
        (data.preview || []).slice(0, 5).forEach(row => {
          html += '<tr>' + cols.map(c => '<td>' + escapeHtml(String(row[c] != null ? row[c] : '')) + '</td>').join('') + '</tr>';
        });
        html += '</tbody>';
        table.innerHTML = html;
        document.getElementById('columnSelect').classList.remove('hidden');
        renderColumnCheckboxes(data.columns || []);
        loadTaskList();
      })
      .catch(e => alert('上传失败：' + e.message));
  }

  on(uploadZone, 'dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
  on(uploadZone, 'dragleave', () => uploadZone.classList.remove('dragover'));
  on(uploadZone, 'drop', e => { e.preventDefault(); uploadZone.classList.remove('dragover'); handleDataFile(e.dataTransfer.files[0]); });
  on(dataFile, 'change', function () { handleDataFile(this.files[0]); });

  function renderColumnCheckboxes(columns) {
    const fc = document.getElementById('featureCheckboxes');
    const tc = document.getElementById('targetCheckboxes');
    fc.innerHTML = '';
    tc.innerHTML = '';
    columns.forEach(col => {
      const lf = document.createElement('label');
      lf.innerHTML = '<input type="checkbox" class="feature-cb" value="' + escapeHtml(col) + '"> ' + escapeHtml(col);
      fc.appendChild(lf);
      const lt = document.createElement('label');
      lt.innerHTML = '<input type="checkbox" class="target-cb" value="' + escapeHtml(col) + '"> ' + escapeHtml(col);
      tc.appendChild(lt);
    });
  }

  async function loadModelsSelect() {
    const list = await fetchJson(API + '/training/models');
    const sel = document.getElementById('modelSelect');
    sel.innerHTML = '<option value="">选择模型</option>' + (list || []).map(m => '<option value="' + escapeHtml(m.name) + '">' + escapeHtml(m.name) + '</option>').join('');
  }

  on(document.getElementById('btnStartTrain'), 'click', async function () {
    const features = Array.from(document.querySelectorAll('.feature-cb:checked')).map(c => c.value);
    const targets = Array.from(document.querySelectorAll('.target-cb:checked')).map(c => c.value);
    if (!currentTaskUuid) { alert('请先上传数据'); return; }
    if (!features.length) { alert('请至少选择一个输入特征'); return; }
    if (!targets.length) { alert('请至少选择一个输出目标'); return; }
    const modelName = document.getElementById('modelSelect').value;
    if (!modelName) { alert('请选择模型'); return; }
    try {
      const res = await fetchJson(API + '/training/start', {
        method: 'POST',
        body: JSON.stringify({
          task_uuid: currentTaskUuid,
          model_name: modelName,
          hyperparams: {},
          feature_columns: features,
          target_columns: targets
        })
      });
      currentTrainingId = res.training_id;
      document.getElementById('trainProgress').classList.remove('hidden');
      document.getElementById('trainResult').classList.add('hidden');
      document.getElementById('progressFill').style.width = '0%';
      pollTrainingProgress();
    } catch (e) {
      alert('启动训练失败：' + e.message);
    }
  });

  function pollTrainingProgress() {
    if (!currentTrainingId) return;
    fetch(API + '/training/progress/' + currentTrainingId)
      .then(r => r.json())
      .then(p => {
        document.getElementById('trainStatus').textContent = p.message || p.status || '训练中...';
        document.getElementById('progressFill').style.width = (p.progress * 100) + '%';
        if (p.status === 'completed') {
          document.getElementById('trainResult').classList.remove('hidden');
          fetch(API + '/training/results/' + currentTrainingId).then(r => r.json()).then(res => {
            const m = res.metrics || {};
            document.getElementById('trainMetrics').textContent = 'R²=' + (m.r2 != null ? m.r2.toFixed(4) : '-') + ' MAE=' + (m.mae != null ? m.mae.toFixed(4) : '-') + ' RMSE=' + (m.rmse != null ? m.rmse.toFixed(4) : '-');
          });
          return;
        }
        if (p.status === 'failed') {
          document.getElementById('trainStatus').textContent = '失败：' + (p.message || '');
          return;
        }
        setTimeout(pollTrainingProgress, 800);
      })
      .catch(() => setTimeout(pollTrainingProgress, 1500));
  }

  on(document.getElementById('btnSaveModel'), 'click', () => {
    if (!currentTrainingId) return;
    document.getElementById('saveModelName').value = '';
    document.getElementById('saveModelModal').classList.remove('hidden');
  });

  on(document.getElementById('saveModelModalClose'), 'click', () => document.getElementById('saveModelModal').classList.add('hidden'));
  on(document.getElementById('saveModelModalCancel'), 'click', () => document.getElementById('saveModelModal').classList.add('hidden'));
  on(document.getElementById('saveModelModalSave'), 'click', async function () {
    const name = document.getElementById('saveModelName').value.trim();
    if (!name) { alert('请输入模型名称'); return; }
    try {
      await fetchJson(API + '/training/save-model', {
        method: 'POST',
        body: JSON.stringify({ training_id: currentTrainingId, model_display_name: name })
      });
      document.getElementById('saveModelModal').classList.add('hidden');
      loadModels();
      showPage('models');
    } catch (e) {
      alert('保存失败：' + e.message);
    }
  });

  async function loadTaskList() {
    try {
      const tasks = await fetchJson(API + '/tasks');
      const el = document.getElementById('taskList');
      el.innerHTML = (tasks || []).map(t => `
        <div class="task-item">
          <span>${escapeHtml(t.task_uuid)} (${t.row_count || 0} 行)</span>
          <span class="status">${escapeHtml(t.status)} ${(t.progress * 100).toFixed(0)}%</span>
        </div>
      `).join('') || '<p class="empty-state">暂无任务</p>';
    } catch (e) {
      document.getElementById('taskList').innerHTML = '<p class="empty-state">加载失败</p>';
    }
  }

  // ---------- 我的模型 ----------
  async function loadModels() {
    try {
      const list = await fetchJson(API + '/models');
      const grid = document.getElementById('modelsGrid');
      const empty = document.getElementById('modelsEmpty');
      grid.innerHTML = '';
      if (!list || list.length === 0) {
        empty.classList.remove('hidden');
        return;
      }
      empty.classList.add('hidden');
      list.forEach(m => {
        const card = document.createElement('div');
        card.className = 'card model-card';
        card.innerHTML = `
          <h3 class="card-title">${escapeHtml(m.name)}</h3>
          <p class="meta">${escapeHtml(m.created_at || '')} · R²=${m.metrics && m.metrics.r2 != null ? m.metrics.r2.toFixed(3) : '-'}</p>
          <div class="card-actions">
            <button type="button" class="btn btn-primary btn-open-model" data-uuid="${m.model_uuid}">打开</button>
            <button type="button" class="btn btn-ghost btn-delete-model" data-uuid="${m.model_uuid}">删除</button>
          </div>
        `;
        grid.appendChild(card);
      });
      qsAll('.btn-open-model').forEach(btn => on(btn, 'click', () => openModelDetail(btn.dataset.uuid)));
      qsAll('.btn-delete-model').forEach(btn => on(btn, 'click', () => deleteModel(btn.dataset.uuid)));
    } catch (e) {
      document.getElementById('modelsEmpty').classList.remove('hidden');
      document.getElementById('modelsEmpty').textContent = '加载失败：' + e.message;
    }
  }

  async function openModelDetail(uuid) {
    currentModelUuid = uuid;
    const listSection = document.getElementById('section-models');
    const detailSection = document.getElementById('section-model-detail');
    listSection.classList.remove('active');
    listSection.classList.add('hidden');
    detailSection.classList.remove('hidden');
    detailSection.classList.add('active');
    try {
    const meta = await fetchJson(API + '/models/' + uuid);
    document.getElementById('modelDetailName').textContent = meta.name || uuid;
    document.getElementById('modelDetailMetrics').textContent = JSON.stringify(meta.metrics || {}, null, 2);
    const form = document.getElementById('singlePredictForm');
    form.innerHTML = (meta.feature_columns || []).map(f => `
      <div class="form-group">
        <label>${escapeHtml(f)}</label>
        <input type="number" step="any" class="input predict-input" data-feature="${escapeHtml(f)}" placeholder="0">
      </div>
    `).join('');
    } catch (e) {
      detailSection.classList.add('hidden');
      detailSection.classList.remove('active');
      listSection.classList.add('active');
      listSection.classList.remove('hidden');
      alert('加载模型详情失败：' + e.message);
    }
  }

  on(document.getElementById('btnBackModels'), 'click', () => {
    currentModelUuid = null;
    document.getElementById('section-model-detail').classList.add('hidden');
    document.getElementById('section-model-detail').classList.remove('active');
    document.getElementById('section-models').classList.remove('hidden');
    document.getElementById('section-models').classList.add('active');
    loadModels();
  });

  on(document.getElementById('btnSinglePredict'), 'click', async function () {
    if (!currentModelUuid) return;
    const inputs = {};
    document.querySelectorAll('.predict-input').forEach(inp => {
      inputs[inp.dataset.feature] = parseFloat(inp.value) || 0;
    });
    try {
      const res = await fetchJson(API + '/models/' + currentModelUuid + '/predict', {
        method: 'POST',
        body: JSON.stringify({ inputs })
      });
      const el = document.getElementById('singlePredictResult');
      el.textContent = JSON.stringify(res, null, 2);
      el.classList.remove('hidden');
    } catch (e) {
      document.getElementById('singlePredictResult').textContent = '预测失败：' + e.message;
      document.getElementById('singlePredictResult').classList.remove('hidden');
    }
  });

  on(document.getElementById('batchPredictFile'), 'change', async function () {
    const file = this.files[0];
    if (!file || !currentModelUuid) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const r = await fetch(API + '/models/' + currentModelUuid + '/batch-predict', { method: 'POST', body: fd });
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'predictions.csv';
      a.click();
      document.getElementById('batchPredictResult').textContent = '已生成 predictions.csv，请查看下载。';
      document.getElementById('batchPredictResult').classList.remove('hidden');
    } catch (e) {
      document.getElementById('batchPredictResult').textContent = '批量预测失败：' + e.message;
      document.getElementById('batchPredictResult').classList.remove('hidden');
    }
  });

  async function deleteModel(uuid) {
    if (!confirm('确定删除该模型？')) return;
    try {
      await fetch(API + '/models/' + uuid, { method: 'DELETE' });
      loadModels();
    } catch (e) {
      alert('删除失败：' + e.message);
    }
  }

  // ---------- 知识库 ----------
  async function loadProjects() {
    try {
      const list = await fetchJson(API + '/knowledge/projects');
      const el = document.getElementById('projectList');
      document.getElementById('projectDetail').classList.add('hidden');
      el.innerHTML = (list || []).map(p => `
        <div class="project-item" data-uuid="${p.project_uuid}">
          <span><strong>${escapeHtml(p.name)}</strong> · ${p.document_count || 0} 个文档</span>
        </div>
      `).join('') || '<p class="empty-state">暂无项目</p>';
      qsAll('.project-item').forEach(item => on(item, 'click', () => openProject(item.dataset.uuid)));
    } catch (e) {
      document.getElementById('projectList').innerHTML = '<p class="empty-state">加载失败</p>';
    }
  }

  async function openProject(uuid) {
    currentProjectUuid = uuid;
    document.getElementById('projectList').classList.add('hidden');
    document.getElementById('projectDetail').classList.remove('hidden');
    const p = await fetchJson(API + '/knowledge/projects/' + uuid);
    document.getElementById('projectDetailName').textContent = p.name || uuid;
    const docs = await fetchJson(API + '/knowledge/projects/' + uuid + '/documents');
    const ul = document.getElementById('docList');
    ul.innerHTML = (docs || []).map(d => `<li>${escapeHtml(d.filename)} <button type="button" class="btn btn-ghost btn-delete-doc" data-id="${d.doc_id}">删除</button></li>`).join('');
    qsAll('.btn-delete-doc').forEach(btn => on(btn, 'click', () => deleteDoc(uuid, btn.dataset.id)));
  }

  on(document.getElementById('btnBackProjects'), 'click', () => {
    currentProjectUuid = null;
    document.getElementById('projectDetail').classList.add('hidden');
    document.getElementById('projectList').classList.remove('hidden');
    loadProjects();
  });

  on(document.getElementById('docFile'), 'change', async function () {
    const files = this.files;
    if (!files.length || !currentProjectUuid) return;
    for (let i = 0; i < files.length; i++) {
      const fd = new FormData();
      fd.append('file', files[i]);
      await fetch(API + '/knowledge/projects/' + currentProjectUuid + '/documents', { method: 'POST', body: fd });
    }
    this.value = '';
    openProject(currentProjectUuid);
  });

  async function deleteDoc(projectUuid, docId) {
    await fetch(API + '/knowledge/projects/' + projectUuid + '/documents/' + docId, { method: 'DELETE' });
    openProject(projectUuid);
  }

  on(document.getElementById('btnKnowledgeSearch'), 'click', async function () {
    const query = document.getElementById('knowledgeQuery').value.trim();
    if (!query) return;
    const res = await fetchJson(API + '/knowledge/search', {
      method: 'POST',
      body: JSON.stringify({ query, top_k: 5 })
    });
    const el = document.getElementById('searchResults');
    el.innerHTML = (res || []).map(r => `
      <div class="search-result-item">
        <strong>${escapeHtml(r.document_title)}</strong> (${escapeHtml(r.project_name)}) <span class="score">${r.score.toFixed(2)}</span>
        <p>${escapeHtml(r.content_snippet)}</p>
      </div>
    `).join('') || '<p class="empty-state">无结果</p>';
  });

  on(document.getElementById('projectModalClose'), 'click', () => document.getElementById('projectModal').classList.add('hidden'));
  on(document.getElementById('projectModalCancel'), 'click', () => document.getElementById('projectModal').classList.add('hidden'));
  on(document.getElementById('btnNewProject'), 'click', () => document.getElementById('projectModal').classList.remove('hidden'));
  on(document.getElementById('projectModalSave'), 'click', async function () {
    const name = document.getElementById('projectName').value.trim();
    if (!name) { alert('请输入项目名称'); return; }
    const description = document.getElementById('projectDesc').value.trim();
    await fetchJson(API + '/knowledge/projects', {
      method: 'POST',
      body: JSON.stringify({ name, description, tags: [] })
    });
    document.getElementById('projectModal').classList.add('hidden');
    loadProjects();
  });

  // ---------- 智能助手 ----------
  const ragProjectSelect = document.getElementById('ragProjectSelect');
  const ragProjects = document.getElementById('ragProjects');
  qsAll('input[name="agentMode"]').forEach(radio => on(radio, 'change', function () {
    ragProjectSelect.classList.toggle('hidden', this.value !== 'rag');
    if (this.value === 'rag') loadRagProjects();
  }));

  async function loadRagProjects() {
    const list = await fetchJson(API + '/knowledge/projects');
    ragProjects.innerHTML = '<option value="">选择项目</option>' + (list || []).map(p => '<option value="' + p.project_uuid + '">' + escapeHtml(p.name) + '</option>').join('');
  }

  on(document.getElementById('btnSendChat'), 'click', sendChat);
  on(document.getElementById('chatInput'), 'keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
  });

  function hideChatWelcome() {
    const w = document.getElementById('chatWelcome');
    if (w) w.classList.add('hidden');
  }

  async function sendChat() {
    const input = document.getElementById('chatInput');
    const msg = input.value.trim();
    if (!msg) return;
    hideChatWelcome();
    const mode = document.querySelector('input[name="agentMode"]:checked').value;
    const projectUuids = mode === 'rag' && ragProjects.value ? [ragProjects.value] : null;
    const history = await fetchJson(API + '/agent/history');
    const messages = document.getElementById('chatMessages');
    const userDiv = document.createElement('div');
    userDiv.className = 'chat-msg user';
    userDiv.textContent = msg;
    messages.appendChild(userDiv);
    input.value = '';
    const assistantDiv = document.createElement('div');
    assistantDiv.className = 'chat-msg assistant';
    assistantDiv.textContent = '...';
    messages.appendChild(assistantDiv);
    messages.scrollTop = messages.scrollHeight;
    const body = JSON.stringify({ message: msg, mode, project_uuids: projectUuids, history: history || [] });
    const r = await fetch(API + '/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';
    assistantDiv.textContent = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          try {
            const data = JSON.parse(line.slice(6));
            if (data.type === 'token' && data.content) full += data.content;
            if (data.type === 'error') full += '\n错误：' + data.content;
          } catch (_) {}
        }
      }
      assistantDiv.textContent = full || '...';
      messages.scrollTop = messages.scrollHeight;
    }
    assistantDiv.textContent = full || '(无回复)';
  }

  // ---------- 导航 ----------
  qsAll('.nav-item').forEach(nav => on(nav, 'click', function (e) {
    e.preventDefault();
    showPage(this.dataset.page);
  }));

  initTheme();
  loadModelsSelect();
  showPage('analysis');
})();
