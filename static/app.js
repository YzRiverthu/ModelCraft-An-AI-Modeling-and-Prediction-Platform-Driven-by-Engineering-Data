(function () {
  const API = '/api';
  if (typeof marked !== 'undefined') marked.setOptions({ gfm: true, breaks: true });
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

  const AGENT_LAST_SESSION_KEY = 'agentLastSessionId';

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
    const titleEl = document.getElementById('pageTitle');
    if (titleEl) titleEl.textContent = pageTitles[pageId] || pageId;
    if (pageId === 'analysis') loadAnalysisCards();
    if (pageId === 'training') loadTaskList();
    if (pageId === 'models' && !currentModelUuid) loadModels();
    if (pageId === 'knowledge' && !currentProjectUuid) loadProjects();
    if (pageId === 'agent') {
      initAgentPage().catch(function (err) {
        console.error('智能助手初始化失败:', err);
      });
    }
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

  function shortTaskId(uuid) {
    if (!uuid) return '';
    if (uuid.length <= 14) return uuid;
    return uuid.slice(0, 8) + '…';
  }

  function formatTaskStatus(t) {
    const st = (t.status || '').toLowerCase();
    const p = typeof t.progress === 'number' ? t.progress : 0;
    if (st === 'idle') return '未训练';
    if (st === 'running') return '训练中 ' + Math.round(p * 100) + '%';
    if (st === 'completed') return '已完成';
    if (st === 'failed') return '训练失败';
    return st ? st : '—';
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
      lf.className = 'checkbox-pill';
      lf.innerHTML = '<input type="checkbox" class="feature-cb" value="' + escapeHtml(col) + '"><span class="checkbox-pill-text">' + escapeHtml(col) + '</span>';
      fc.appendChild(lf);
      const lt = document.createElement('label');
      lt.className = 'checkbox-pill';
      lt.innerHTML = '<input type="checkbox" class="target-cb" value="' + escapeHtml(col) + '"><span class="checkbox-pill-text">' + escapeHtml(col) + '</span>';
      tc.appendChild(lt);
    });
    qsAll('.feature-cb').forEach(cb => {
      on(cb, 'change', function () {
        if (!this.checked) return;
        const v = this.value;
        tc.querySelectorAll('.target-cb').forEach(t => {
          if (t.value === v) t.checked = false;
        });
      });
    });
    qsAll('.target-cb').forEach(cb => {
      on(cb, 'change', function () {
        if (!this.checked) return;
        const v = this.value;
        fc.querySelectorAll('.feature-cb').forEach(f => {
          if (f.value === v) f.checked = false;
        });
      });
    });
  }

  /** multiIn/multiOut：本平台训练流程是否支持；multiOutNative：sklearn 是否原生多输出（否则为封装） */
  const MODEL_INFO = {
    linear_regression: {
      title: '线性回归',
      tags: ['回归', '速度快'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '假设目标与特征近似线性相关，训练极快，系数可解释，适合作为基线。',
      note: '对异常值较敏感；若关系明显非线性，可换树模型或 MLP。'
    },
    ridge: {
      title: '岭回归',
      tags: ['回归', '防过拟合'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '在平方损失上增加 L2 正则，缓解特征相关或维数较高时的过拟合。',
      note: '超参数 alpha 越大惩罚越强；可先试默认再调参。'
    },
    lasso: {
      title: 'Lasso',
      tags: ['回归', '特征选择'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: 'L1 正则易使部分系数为 0，有一定变量筛选作用。',
      note: '强相关特征下表现与岭回归不同；多输出时各目标独立建模。'
    },
    decision_tree: {
      title: '决策树',
      tags: ['非线性', '可解释'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '分段规则、易可视化；单棵树易过拟合，深度需控制。',
      note: '数据量很小时谨慎加深 max_depth。'
    },
    random_forest: {
      title: '随机森林',
      tags: ['稳健', '泛化好'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '多棵决策树投票/平均，对噪声相对稳健，工业场景常用。',
      note: '训练比单棵树慢；可观察特征重要性（若后续界面提供）。'
    },
    gradient_boosting: {
      title: '梯度提升树',
      tags: ['精度高', '非线性'],
      multiIn: true,
      multiOut: true,
      multiOutNative: false,
      summary: '串行拟合残差，精度常优于单棵决策树，适合表格数据。',
      note: '训练时间较长；小样本注意过拟合。'
    },
    xgboost: {
      title: 'XGBoost',
      tags: ['表格强', '竞赛常用'],
      multiIn: true,
      multiOut: true,
      multiOutNative: false,
      summary: '高效梯度提升实现，适合中等以上样本量的结构化数据。',
      note: '依赖已安装 xgboost；超参数较多时可后续调优。'
    },
    lightgbm: {
      title: 'LightGBM',
      tags: ['速度快', '大数据'],
      multiIn: true,
      multiOut: true,
      multiOutNative: false,
      summary: '基于直方图的分裂策略，训练快，内存占用相对友好。',
      note: '依赖已安装 lightgbm；类别特征多时可优先考虑。'
    },
    svr: {
      title: '支持向量回归 SVR',
      tags: ['核方法', '中小数据'],
      multiIn: true,
      multiOut: true,
      multiOutNative: false,
      summary: '通过核函数处理非线性；对特征尺度敏感（训练前已标准化）。',
      note: '样本很大时训练慢；更在意速度可换随机森林或 LightGBM。'
    },
    knn: {
      title: 'K 近邻',
      tags: ['非参数', '惰性学习'],
      multiIn: true,
      multiOut: true,
      multiOutNative: false,
      summary: '无显式训练阶段，预测依赖邻近样本；实现简单。',
      note: '维数高时距离意义变弱；大数据集预测可能较慢。'
    },
    mlp: {
      title: '多层感知机 MLP',
      tags: ['神经网络', '非线性'],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '小型全连接网络，可拟合较强非线性；需足够样本避免过拟合。',
      note: '对随机种子与迭代次数敏感；小样本建议先试树模型。'
    }
  };

  function modelIoSvgOk() {
    return '<svg class="model-io-glyph model-io-glyph--ok" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>';
  }

  function modelIoSvgNo() {
    return '<svg class="model-io-glyph model-io-glyph--no" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59 20.59 17 12 16.41 8.41 20.59 7 17 8.41 13.59 12z"/></svg>';
  }

  function modelIoStripHtml(info) {
    const mi = info.multiIn !== false;
    const mo = info.multiOut !== false;
    const mimo = mi && mo;
    const native = info.multiOutNative !== false;
    const wrapTitle = '多输出由平台封装（MultiOutput）实现';
    const ok = modelIoSvgOk();
    const no = modelIoSvgNo();
    const badgeWrap = mimo && !native
      ? '<span class="model-io-badge" title="' + escapeHtml(wrapTitle) + '">封装</span>'
      : '';
    return (
      '<div class="model-io-strip" role="group" aria-label="输入输出能力">' +
      '<div class="model-io-caption">输入 / 输出</div>' +
      '<div class="model-io-row">' +
      '<span class="model-io-label">多输入 · 多输出</span>' +
      '<span class="model-io-icons">' +
      (mimo
        ? '<span class="model-io-icon model-io-icon--yes" title="支持多列特征与多列目标">' + ok + '</span>' + badgeWrap
        : '<span class="model-io-icon model-io-icon--no" title="当前训练流程不支持">' + no + '</span>') +
      '</span></div>' +
      '</div>'
    );
  }

  function modelInfoHtml(name) {
    const info = MODEL_INFO[name] || {
      title: name,
      tags: [],
      multiIn: true,
      multiOut: true,
      multiOutNative: true,
      summary: '请结合数据规模与业务可解释性选择模型。',
      note: ''
    };
    const tags = (info.tags || []).map(t => '<span class="model-tag">' + escapeHtml(t) + '</span>').join('');
    return (
      '<div class="model-info-card">' +
      '<div class="model-info-head"><strong class="model-info-title">' + escapeHtml(info.title) + '</strong>' +
      '<span class="model-info-id">' + escapeHtml(name) + '</span></div>' +
      (tags ? '<div class="model-info-tags">' + tags + '</div>' : '') +
      modelIoStripHtml(info) +
      '<dl class="model-info-dl">' +
      '<dt>特点</dt><dd>' + escapeHtml(info.summary) + '</dd>' +
      (info.note ? '<dt>提示</dt><dd>' + escapeHtml(info.note) + '</dd>' : '') +
      '</dl></div>'
    );
  }

  function setModelPickerAside(name) {
    const hint = document.getElementById('modelPickerAsideHint');
    const body = document.getElementById('modelPickerAsideBody');
    if (!name) {
      hint.classList.remove('hidden');
      body.classList.add('hidden');
      body.innerHTML = '';
      return;
    }
    hint.classList.add('hidden');
    body.classList.remove('hidden');
    body.innerHTML = modelInfoHtml(name);
  }

  function clearModelPickerDropdownStyles(dd) {
    if (!dd) return;
    ['position', 'left', 'top', 'width', 'right', 'maxHeight', 'zIndex'].forEach(function (k) {
      dd.style[k] = '';
    });
  }

  /** 使用 fixed 定位，避免被 .content overflow 裁剪导致「点不开」 */
  function positionModelPickerDropdown() {
    const trigger = document.getElementById('modelPickerTrigger');
    const dd = document.getElementById('modelPickerDropdown');
    if (!trigger || !dd || dd.classList.contains('hidden')) return;
    const r = trigger.getBoundingClientRect();
    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minPanelW = 360;
    const w = Math.min(Math.max(r.width, minPanelW), vw - margin * 2);
    let left = r.left;
    if (left + w > vw - margin) left = Math.max(margin, vw - margin - w);
    const spaceBelow = vh - r.bottom - margin;
    const maxH = Math.max(160, Math.min(320, Math.max(120, spaceBelow - 8)));
    dd.style.position = 'fixed';
    dd.style.left = left + 'px';
    dd.style.top = (r.bottom + 6) + 'px';
    dd.style.width = w + 'px';
    dd.style.right = 'auto';
    dd.style.zIndex = '300';
    dd.style.maxHeight = maxH + 'px';
  }

  function closeModelPicker() {
    const dd = document.getElementById('modelPickerDropdown');
    const tr = document.getElementById('modelPickerTrigger');
    if (!dd || !tr) return;
    clearModelPickerDropdownStyles(dd);
    dd.classList.add('hidden');
    tr.setAttribute('aria-expanded', 'false');
  }

  function openModelPicker() {
    const dd = document.getElementById('modelPickerDropdown');
    const tr = document.getElementById('modelPickerTrigger');
    if (!dd || !tr) return;
    setModelPickerAside(null);
    dd.classList.remove('hidden');
    tr.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(function () {
      positionModelPickerDropdown();
      requestAnimationFrame(positionModelPickerDropdown);
    });
  }

  function syncModelPickerFromSelect() {
    const sel = document.getElementById('modelSelect');
    const label = document.getElementById('modelPickerTriggerLabel');
    const sub = document.getElementById('modelPickerTriggerSub');
    const v = sel && sel.value;
    if (label) label.textContent = v ? (MODEL_INFO[v] && MODEL_INFO[v].title ? MODEL_INFO[v].title + ' · ' + v : v) : '选择模型';
    if (sub) sub.textContent = v ? '已选择 · 可重新展开更换' : '悬停列表项可查看适用场景';
    qsAll('.model-picker-item').forEach(li => {
      li.classList.toggle('active', li.dataset.name === v);
    });
  }

  function initModelPicker() {
    const picker = document.getElementById('modelPicker');
    const trigger = document.getElementById('modelPickerTrigger');
    const dd = document.getElementById('modelPickerDropdown');
    const list = document.getElementById('modelPickerList');
    if (!picker || !trigger || !dd || !list) return;
    on(trigger, 'click', function (e) {
      e.stopPropagation();
      if (dd.classList.contains('hidden')) openModelPicker();
      else closeModelPicker();
    });
    on(document, 'click', function () {
      closeModelPicker();
    });
    on(picker, 'click', function (e) {
      e.stopPropagation();
    });
    on(list, 'click', function (e) {
      const li = e.target.closest('.model-picker-item');
      if (!li || !li.dataset.name) return;
      const sel = document.getElementById('modelSelect');
      if (sel) {
        sel.value = li.dataset.name;
        syncModelPickerFromSelect();
      }
      closeModelPicker();
    });
    on(list, 'keydown', function (e) {
      const li = e.target.closest('.model-picker-item');
      if (!li || !li.dataset.name) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      const sel = document.getElementById('modelSelect');
      if (sel) {
        sel.value = li.dataset.name;
        syncModelPickerFromSelect();
      }
      closeModelPicker();
    });
    on(list, 'mouseover', function (e) {
      const li = e.target.closest('.model-picker-item');
      if (li && li.dataset.name) setModelPickerAside(li.dataset.name);
    });
    on(list, 'focusin', function (e) {
      const li = e.target.closest('.model-picker-item');
      if (li && li.dataset.name) setModelPickerAside(li.dataset.name);
    });
    on(dd, 'mouseleave', function () {
      setModelPickerAside(null);
    });
    on(document, 'keydown', function (e) {
      if (e.key !== 'Escape') return;
      const open = document.getElementById('modelPickerDropdown');
      if (open && !open.classList.contains('hidden')) closeModelPicker();
    });
    on(window, 'resize', function () {
      const open = document.getElementById('modelPickerDropdown');
      if (open && !open.classList.contains('hidden')) positionModelPickerDropdown();
    });
    document.addEventListener('scroll', function (e) {
      const dd = document.getElementById('modelPickerDropdown');
      if (!dd || dd.classList.contains('hidden')) return;
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest('.model-picker-dropdown')) return;
      closeModelPicker();
    }, true);
  }

  async function loadModelsSelect() {
    const list = await fetchJson(API + '/training/models');
    const sel = document.getElementById('modelSelect');
    sel.innerHTML = '<option value="">选择模型</option>' + (list || []).map(m => '<option value="' + escapeHtml(m.name) + '">' + escapeHtml(m.name) + '</option>').join('');
    const ul = document.getElementById('modelPickerList');
    if (ul) {
      ul.innerHTML = (list || []).map(m => {
        const title = (MODEL_INFO[m.name] && MODEL_INFO[m.name].title) ? MODEL_INFO[m.name].title : m.name;
        return '<li class="model-picker-item" role="option" tabindex="0" data-name="' + escapeHtml(m.name) + '">' +
          '<span class="model-picker-item-title">' + escapeHtml(title) + '</span>' +
          '<span class="model-picker-item-id">' + escapeHtml(m.name) + '</span></li>';
      }).join('');
    }
    syncModelPickerFromSelect();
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
      el.innerHTML = (tasks || []).map(t => {
        const id = t.task_uuid || '';
        const label = shortTaskId(id) + '（' + (t.row_count || 0) + ' 行）';
        return `
        <div class="task-item">
          <span class="task-item-main" title="${escapeHtml(id)}">${escapeHtml(label)}</span>
          <span class="status task-status-badge task-status-badge--${escapeHtml((t.status || 'idle').toLowerCase())}">${escapeHtml(formatTaskStatus(t))}</span>
        </div>`;
      }).join('') || '<p class="empty-state">暂无任务</p>';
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

  // ---------- 智能助手：会话 + 统一 RAG + Markdown + 引用 ----------
  let currentSessionId = null;

  function hideChatWelcome() {
    const w = document.getElementById('chatWelcome');
    if (w) w.classList.add('hidden');
  }

  async function initAgentPage() {
    const savedSessionId = localStorage.getItem(AGENT_LAST_SESSION_KEY);
    let list = [];
    try {
      list = await fetchJson(API + '/agent/sessions');
    } catch (e) {
      console.error('加载会话列表失败:', e);
    }
    if (savedSessionId && (list || []).some(s => s.session_id === savedSessionId)) {
      currentSessionId = savedSessionId;
    } else if (list && list.length > 0) {
      currentSessionId = list[0].session_id;
      localStorage.setItem(AGENT_LAST_SESSION_KEY, currentSessionId);
    } else {
      currentSessionId = null;
    }
    await loadAgentSessions(list);
    if (currentSessionId) {
      try {
        const session = await fetchJson(API + '/agent/sessions/' + currentSessionId);
        renderChatMessages(session.messages || []);
        if ((session.messages || []).length > 0) hideChatWelcome();
      } catch (e) {
        console.error(e);
        currentSessionId = null;
        localStorage.removeItem(AGENT_LAST_SESSION_KEY);
        await createNewSession();
      }
    } else {
      await createNewSession();
    }
  }

  async function loadAgentSessions(prefetchedList) {
    try {
      const list = prefetchedList != null ? prefetchedList : await fetchJson(API + '/agent/sessions');
      const el = document.getElementById('agentSessionsList');
      el.innerHTML = '';
      (list || []).forEach(s => {
        const item = document.createElement('div');
        item.className = 'agent-session-item' + (s.session_id === currentSessionId ? ' active' : '');
        item.dataset.sessionId = s.session_id;
        const cnt = typeof s.message_count === 'number' ? s.message_count : 0;
        item.innerHTML = `
          <div class="agent-session-body">
            <span class="agent-session-title">${escapeHtml(s.title || '新会话')}</span>
            <span class="agent-session-meta">${cnt > 0 ? cnt + ' 条消息' : '空会话'}</span>
          </div>
          <button type="button" class="agent-session-delete" data-session-id="${s.session_id}" title="删除会话" aria-label="删除">×</button>
        `;
        el.appendChild(item);
        on(item, 'click', function (e) {
          if (e.target.classList.contains('agent-session-delete')) return;
          switchSession(s.session_id);
        });
        const delBtn = item.querySelector('.agent-session-delete');
        if (delBtn) on(delBtn, 'click', function (e) { e.stopPropagation(); deleteAgentSession(s.session_id); });
      });
      return list || [];
    } catch (e) {
      console.error(e);
      return [];
    }
  }

  async function createNewSession() {
    const res = await fetchJson(API + '/agent/sessions', { method: 'POST', body: '{}' });
    currentSessionId = res.session_id;
    localStorage.setItem(AGENT_LAST_SESSION_KEY, currentSessionId);
    await loadAgentSessions();
    renderChatMessages([]);
  }

  async function switchSession(sessionId) {
    if (sessionId === currentSessionId) return;
    currentSessionId = sessionId;
    localStorage.setItem(AGENT_LAST_SESSION_KEY, sessionId);
    await loadAgentSessions();
    try {
      const session = await fetchJson(API + '/agent/sessions/' + sessionId);
      renderChatMessages(session.messages || []);
      if ((session.messages || []).length > 0) hideChatWelcome();
    } catch (e) {
      renderChatMessages([]);
    }
  }

  async function deleteAgentSession(sessionId) {
    if (!confirm('确定删除该会话？')) return;
    try {
      await fetch(API + '/agent/sessions/' + sessionId, { method: 'DELETE' });
      if (currentSessionId === sessionId) {
        currentSessionId = null;
        localStorage.removeItem(AGENT_LAST_SESSION_KEY);
        await createNewSession();
      } else {
        await loadAgentSessions();
      }
    } catch (e) {
      alert('删除失败：' + e.message);
    }
  }

  function renderChatMessages(messages) {
    const container = document.getElementById('chatMessages');
    const welcome = document.getElementById('chatWelcome');
    container.querySelectorAll('.chat-msg-row').forEach(n => n.remove());
    if (!messages || messages.length === 0) {
      welcome.classList.remove('hidden');
      return;
    }
    welcome.classList.add('hidden');
    messages.forEach(m => {
      const row = document.createElement('div');
      row.className = 'chat-msg-row ' + m.role;
      if (m.role === 'user') {
        row.innerHTML = `
          <div class="chat-msg-avatar user-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          </div>
          <div class="chat-msg-content-wrap">
            <div class="chat-msg user">${escapeHtml(m.content)}</div>
          </div>
        `;
      } else {
        const html = typeof marked !== 'undefined' ? marked.parse(m.content || '') : escapeHtml(m.content || '');
        let refHtml = '';
        if (m.sources && m.sources.length > 0) {
          refHtml = `
            <div class="chat-references">
              <div class="chat-references-title">引用来源</div>
              <ul class="chat-references-list">
                ${m.sources.map((r, i) => `
                  <li class="chat-ref-item">
                    <span class="chat-ref-index">[${i + 1}]</span>
                    <div class="chat-ref-body">
                      <span class="chat-ref-doc">${escapeHtml(r.document_title || '')}</span>
                      <span class="chat-ref-project">${escapeHtml(r.project_name || '')}</span>
                      <p class="chat-ref-snippet">${escapeHtml((r.content_snippet || '').slice(0, 200))}${(r.content_snippet || '').length > 200 ? '…' : ''}</p>
                    </div>
                  </li>
                `).join('')}
              </ul>
            </div>
          `;
        }
        row.innerHTML = `
          <div class="chat-msg-avatar assistant-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </div>
          <div class="chat-msg-content-wrap">
            <div class="chat-msg assistant markdown-body">${html}</div>
            ${refHtml}
          </div>
        `;
      }
      container.appendChild(row);
    });
    container.scrollTop = container.scrollHeight;
  }

  on(document.getElementById('btnNewChat'), 'click', createNewSession);
  on(document.getElementById('btnSendChat'), 'click', sendChat);
  on(document.getElementById('chatInput'), 'keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
  });

  async function sendChat() {
    const input = document.getElementById('chatInput');
    if (!input) {
      console.warn('sendChat: chatInput 元素未找到，请确认当前在智能助手页面');
      return;
    }
    const msg = (input.value || '').trim();
    if (!msg) return;
    try {
      if (!currentSessionId) {
        try {
          await createNewSession();
        } catch (e) {
          console.warn('创建会话失败，将不保存历史：', e);
        }
      }
    } catch (e) {
      console.error('sendChat init:', e);
      alert('初始化失败：' + (e && e.message));
      return;
    }
    hideChatWelcome();
    const messages = document.getElementById('chatMessages');
    if (!messages) return;
    const userRow = document.createElement('div');
    userRow.className = 'chat-msg-row user';
    userRow.innerHTML = `
      <div class="chat-msg-avatar user-avatar" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
      </div>
      <div class="chat-msg-content-wrap">
        <div class="chat-msg user">${escapeHtml(msg)}</div>
      </div>
    `;
    messages.appendChild(userRow);
    input.value = '';

    const assistantRow = document.createElement('div');
    assistantRow.className = 'chat-msg-row assistant';
    assistantRow.innerHTML = `
      <div class="chat-msg-avatar assistant-avatar" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      </div>
      <div class="chat-msg-content-wrap">
        <div class="chat-msg assistant markdown-body">...</div>
      </div>
    `;
    messages.appendChild(assistantRow);
    const assistantContent = assistantRow.querySelector('.chat-msg.assistant');
    const contentWrap = assistantRow.querySelector('.chat-msg-content-wrap');
    messages.scrollTop = messages.scrollHeight;

    const body = JSON.stringify({
      message: msg,
      session_id: currentSessionId,
      project_uuids: null
    });
    let r;
    try {
      r = await fetch(API + '/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body
      });
    } catch (e) {
      console.error('发送请求失败:', e);
      assistantContent.textContent = '发送失败：' + (e && e.message);
      assistantContent.classList.remove('streaming');
      return;
    }
    if (!r.ok) {
      const errText = await r.text();
      assistantContent.textContent = '请求失败 ' + r.status + (errText ? ': ' + errText.slice(0, 200) : '');
      assistantContent.classList.remove('streaming');
      return;
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';
    let sources = [];
    assistantContent.textContent = '';
    assistantContent.classList.add('streaming');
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
            if (data.type === 'error') full += (full ? '\n' : '') + '错误：' + data.content;
            if (data.type === 'done' && data.sources) sources = data.sources || [];
          } catch (_) {}
        }
      }
      const html = typeof marked !== 'undefined' ? marked.parse(full || '...') : escapeHtml(full || '...');
      assistantContent.innerHTML = html;
      messages.scrollTop = messages.scrollHeight;
    }
    assistantContent.classList.remove('streaming');
    const finalHtml = typeof marked !== 'undefined' ? marked.parse(full || '(无回复)') : escapeHtml(full || '(无回复)');
    assistantContent.innerHTML = finalHtml;

    if (sources.length > 0) {
      const refBlock = document.createElement('div');
      refBlock.className = 'chat-references';
      refBlock.innerHTML = `
        <div class="chat-references-title">引用来源</div>
        <ul class="chat-references-list">
          ${sources.map((r, i) => `
            <li class="chat-ref-item">
              <span class="chat-ref-index">[${i + 1}]</span>
              <div class="chat-ref-body">
                <span class="chat-ref-doc">${escapeHtml(r.document_title || '')}</span>
                <span class="chat-ref-project">${escapeHtml(r.project_name || '')}</span>
                <p class="chat-ref-snippet">${escapeHtml((r.content_snippet || '').slice(0, 200))}${(r.content_snippet || '').length > 200 ? '…' : ''}</p>
              </div>
            </li>
          `).join('')}
        </ul>
      `;
      contentWrap.appendChild(refBlock);
    }
    messages.scrollTop = messages.scrollHeight;
    loadAgentSessions().catch(function () {});
  }

  // ---------- 导航 ----------
  qsAll('.nav-item').forEach(nav => on(nav, 'click', function (e) {
    e.preventDefault();
    showPage(this.dataset.page);
  }));

  initTheme();
  initModelPicker();
  loadModelsSelect();
  showPage('analysis');
})();
