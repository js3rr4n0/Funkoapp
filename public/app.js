'use strict';

/* ============ Utilidades ============ */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
const money = (n) => '$' + (Number(n) || 0).toFixed(2);
const fmtDate = (s) => { const d = new Date(s); return d.toLocaleString('es', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }); };

function toast(msg, type = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show ' + type;
  setTimeout(() => { el.className = 'toast ' + type; }, 3200);
}

async function api(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

/* ============ Navegación por pestañas ============ */
const views = {};
$$('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    $$('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    $$('.view').forEach((v) => v.classList.add('hidden'));
    const name = tab.dataset.view;
    $('#view-' + name).classList.remove('hidden');
    loadView(name);
  });
});

function loadView(name) {
  if (name === 'dashboard') loadDashboard();
  else if (name === 'pos') loadPOS();
  else if (name === 'inventory') loadInventory();
  else if (name === 'movements') loadMovements();
  else if (name === 'predictions') loadPredictions();
  else if (name === 'logs') loadLogs();
}

/* ============ Dashboard ============ */
async function loadDashboard() {
  try {
    const d = await api('/stats/dashboard');
    $('#dash-cards').innerHTML = `
      ${card('Ventas hoy', money(d.revenue_today), `${d.tickets_today} tickets`, 'ok')}
      ${card('Ventas del mes', money(d.revenue_month), `${d.tickets_month} tickets`, 'accent')}
      ${card('Ganancia del mes', money(d.profit_month), 'utilidad estimada', 'ok')}
      ${card('Figuras activas', d.total_funkos, `${d.total_units} unidades`, '')}
      ${card('Valor inventario', money(d.inventory_value), `costo ${money(d.inventory_cost)}`, 'accent')}
      ${card('Alertas de stock', d.low_stock_count, 'figuras bajo mínimo', d.low_stock_count ? 'warn' : '')}
    `;

    const daily = await api('/stats/sales-daily?days=14');
    renderBarChart($('#dash-chart'), fillDays(daily, 14, 'revenue'), (v) => money(v));

    const low = d.low_stock;
    $('#dash-lowstock').innerHTML = low.length
      ? low.map((f) => `<div class="list-item"><span>${esc(f.name)}</span><span><span class="badge risk">${f.stock}</span> / mín ${f.min_stock}</span></div>`).join('')
      : '<div class="empty">Todo el stock está por encima del mínimo 👍</div>';
  } catch (e) { toast(e.message, 'error'); }
}

function card(label, value, sub, cls = '') {
  return `<div class="card ${cls}"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub || ''}</div></div>`;
}

/* ============ POS ============ */
let cart = [];
let posProducts = [];

async function loadPOS() {
  await refreshPosProducts();
  renderCart();
}
async function refreshPosProducts() {
  const q = $('#pos-search').value.trim();
  posProducts = await api('/funkos' + (q ? '?q=' + encodeURIComponent(q) : ''));
  $('#pos-products').innerHTML = posProducts.map((f) => `
    <div class="product ${f.stock <= 0 ? 'out' : ''}" data-id="${f.id}">
      <span class="p-stock">stock ${f.stock}</span>
      ${f.image_url ? `<img class="p-thumb" src="${esc(f.image_url)}" alt="">` : ''}
      <div class="p-name">${esc(f.name)}</div>
      <div class="p-series">${esc(f.series || '')}</div>
      <div class="p-price">${money(f.price)}</div>
    </div>`).join('') || '<div class="empty">Sin figuras. Agrega en Inventario.</div>';

  $$('#pos-products .product').forEach((el) => {
    el.addEventListener('click', () => {
      const f = posProducts.find((p) => p.id == el.dataset.id);
      if (f && f.stock > 0) addToCart(f);
    });
  });
}
$('#pos-search').addEventListener('input', debounce(refreshPosProducts, 300));

function addToCart(f) {
  const line = cart.find((l) => l.funko_id === f.id);
  if (line) {
    if (line.quantity >= f.stock) return toast('No hay más stock disponible', 'error');
    line.quantity++;
  } else {
    cart.push({ funko_id: f.id, name: f.name, unit_price: Number(f.price), quantity: 1, stock: f.stock });
  }
  renderCart();
}

function renderCart() {
  const box = $('#cart-items');
  if (!cart.length) { box.innerHTML = '<div class="empty">Carrito vacío</div>'; }
  else {
    box.innerHTML = cart.map((l, i) => `
      <div class="cart-line">
        <span class="cl-name">${esc(l.name)}<br><small style="color:var(--muted)">${money(l.unit_price)} c/u</small></span>
        <input class="cl-qty" type="number" min="1" max="${l.stock}" value="${l.quantity}" data-i="${i}" />
        <span class="cl-sub">${money(l.unit_price * l.quantity)}</span>
        <button class="cl-del" data-i="${i}">✕</button>
      </div>`).join('');
    $$('.cl-qty', box).forEach((inp) => inp.addEventListener('change', () => {
      const i = +inp.dataset.i; let q = parseInt(inp.value, 10) || 1;
      if (q > cart[i].stock) { q = cart[i].stock; toast('Ajustado al stock disponible', 'error'); }
      cart[i].quantity = Math.max(1, q); renderCart();
    }));
    $$('.cl-del', box).forEach((b) => b.addEventListener('click', () => { cart.splice(+b.dataset.i, 1); renderCart(); }));
  }
  const subtotal = cart.reduce((a, l) => a + l.unit_price * l.quantity, 0);
  const discount = Number($('#cart-discount').value) || 0;
  const tax = Number($('#cart-tax').value) || 0;
  $('#cart-subtotal').textContent = money(subtotal);
  $('#cart-total').textContent = money(subtotal - discount + tax);
}
$('#cart-discount').addEventListener('input', renderCart);
$('#cart-tax').addEventListener('input', renderCart);
$('#btn-clear-cart').addEventListener('click', () => { cart = []; renderCart(); });

$('#btn-checkout').addEventListener('click', async () => {
  if (!cart.length) return toast('El carrito está vacío', 'error');
  try {
    const sale = await api('/sales', { method: 'POST', body: {
      items: cart.map((l) => ({ funko_id: l.funko_id, quantity: l.quantity, unit_price: l.unit_price })),
      discount: Number($('#cart-discount').value) || 0,
      tax: Number($('#cart-tax').value) || 0,
      payment_method: $('#cart-method').value,
      customer: $('#cart-customer').value || null,
    }});
    toast(`Venta #${sale.id} registrada: ${money(sale.total)}`, 'ok');
    cart = []; $('#cart-discount').value = 0; $('#cart-tax').value = 0; $('#cart-customer').value = '';
    renderCart(); refreshPosProducts();
  } catch (e) { toast(e.message, 'error'); }
});

/* ============ Inventario ============ */
async function loadInventory() {
  const q = $('#inv-search').value.trim();
  const funkos = await api('/funkos' + (q ? '?q=' + encodeURIComponent(q) : ''));
  const tb = $('#inv-table tbody');
  tb.innerHTML = funkos.map((f) => `
    <tr>
      <td>${f.image_url ? `<img class="inv-thumb" src="${esc(f.image_url)}" alt="">` : '<span class="inv-thumb-empty">📦</span>'}</td>
      <td>${esc(f.name)}</td><td>${esc(f.series || '')}</td><td>${esc(f.number || '')}</td><td>${esc(f.category || '')}</td>
      <td class="num">${money(f.cost)}</td><td class="num">${money(f.price)}</td>
      <td class="num">${f.stock <= f.min_stock ? `<span class="badge risk">${f.stock}</span>` : f.stock}</td>
      <td class="num">${f.min_stock}</td>
      <td class="num">
        <button class="btn small" data-edit="${f.id}">Editar</button>
        <button class="btn small danger" data-del="${f.id}">Baja</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="10" class="empty">Sin figuras registradas</td></tr>';

  $$('[data-edit]', tb).forEach((b) => b.addEventListener('click', () => openFunkoModal(funkos.find((f) => f.id == b.dataset.edit))));
  $$('[data-del]', tb).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('¿Dar de baja esta figura?')) return;
    try { await api('/funkos/' + b.dataset.del, { method: 'DELETE' }); toast('Figura dada de baja', 'ok'); loadInventory(); }
    catch (e) { toast(e.message, 'error'); }
  }));
}
$('#inv-search').addEventListener('input', debounce(loadInventory, 300));

/* Modal figura */
let currentPhoto = null; // data URI de la foto (comprimida) o URL existente

function setPhotoPreview(src) {
  currentPhoto = src || null;
  const img = $('#f-photo-preview');
  const ph = $('#f-photo-placeholder');
  const rm = $('#btn-remove-photo');
  if (src) {
    img.src = src; img.classList.remove('hidden');
    ph.classList.add('hidden'); rm.classList.remove('hidden');
  } else {
    img.src = ''; img.classList.add('hidden');
    ph.classList.remove('hidden'); rm.classList.add('hidden');
  }
}

// Comprime una imagen a JPEG (máx 800px de lado) para no saturar la BD ni el envío.
function compressImage(file, maxSize = 800, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxSize) { height = Math.round(height * maxSize / width); width = maxSize; }
        else if (height >= width && height > maxSize) { width = Math.round(width * maxSize / height); height = maxSize; }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la imagen'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

$('#f-photo').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const dataUri = await compressImage(file);
    setPhotoPreview(dataUri);
  } catch (err) { toast(err.message, 'error'); }
  finally { e.target.value = ''; }
});
$('#btn-remove-photo').addEventListener('click', () => { setPhotoPreview(null); $('#f-image').value = ''; });

function openFunkoModal(funko) {
  $('#modal-funko-title').textContent = funko ? 'Editar figura' : 'Nueva figura';
  $('#f-id').value = funko?.id || '';
  $('#f-name').value = funko?.name || '';
  $('#f-series').value = funko?.series || '';
  $('#f-number').value = funko?.number || '';
  $('#f-category').value = funko?.category || '';
  $('#f-barcode').value = funko?.barcode || '';
  $('#f-image').value = (funko?.image_url && !funko.image_url.startsWith('data:')) ? funko.image_url : '';
  $('#f-cost').value = funko?.cost ?? 0;
  $('#f-price').value = funko?.price ?? 0;
  $('#f-stock').value = funko?.stock ?? 0;
  $('#f-minstock').value = funko?.min_stock ?? 0;
  $('#f-stock').disabled = false;
  // El campo de stock es editable siempre; al editar, cambiarlo registra un ajuste.
  $('#f-stock').closest('.field').firstChild.textContent = funko ? 'Stock actual (al cambiarlo se registra un ajuste) ' : 'Stock inicial ';
  setPhotoPreview(funko?.image_url || null);
  $('#ai-result').classList.add('hidden');
  $('#modal-funko').classList.remove('hidden');
}
$('#btn-new-funko').addEventListener('click', () => openFunkoModal(null));

/* Descargar todas las fotos en un ZIP */
$('#btn-download-images').addEventListener('click', async () => {
  const btn = $('#btn-download-images');
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Generando ZIP...';
  try {
    const res = await fetch('/api/export/images.zip');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Error ${res.status}`);
    }
    const blob = await res.blob();
    const dispo = res.headers.get('Content-Disposition') || '';
    const m = dispo.match(/filename="([^"]+)"/);
    const filename = m ? m[1] : 'funkos-imagenes.zip';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('ZIP descargado', 'ok');
  } catch (e) { toast(e.message, 'error'); }
  finally { btn.disabled = false; btn.textContent = original; }
});

$('#form-funko').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#f-id').value;
  // La foto (data URI) tiene prioridad; si no hay foto se usa la URL escrita.
  const image_url = currentPhoto || $('#f-image').value || null;
  const body = {
    name: $('#f-name').value, series: $('#f-series').value, number: $('#f-number').value,
    category: $('#f-category').value, barcode: $('#f-barcode').value, image_url,
    cost: Number($('#f-cost').value), price: Number($('#f-price').value),
    stock: Number($('#f-stock').value), min_stock: Number($('#f-minstock').value),
  };
  try {
    if (id) await api('/funkos/' + id, { method: 'PUT', body });
    else await api('/funkos', { method: 'POST', body });
    toast('Figura guardada', 'ok');
    closeModals(); loadInventory();
  } catch (e) { toast(e.message, 'error'); }
});

/* Identificación con Gemini (por texto y/o foto) */
function applyIdentifyResult(r) {
  if (r.name) $('#f-name').value = r.name;
  if (r.series) $('#f-series').value = r.series;
  if (r.category) $('#f-category').value = r.category;
  if (r.number) $('#f-number').value = r.number;
  if (r.price != null) $('#f-price').value = r.price;
  const box = $('#ai-result');
  box.innerHTML = `
    <div class="ai-price">${r.price != null ? money(r.price) : '—'} <small style="color:var(--muted)">(confianza: ${esc(r.confidence)})</small></div>
    <div style="margin-top:6px"><b>${esc(r.name || '')}</b>${r.number ? ' · #' + esc(r.number) : ''}</div>
    <div>📺 Origen: ${esc(r.series || '—')} &nbsp;·&nbsp; 🏷️ ${esc(r.category || '—')}</div>
    <div style="margin-top:6px;color:var(--muted)">${esc(r.reasoning || '')}</div>
    <small style="color:var(--muted)">Modelo: ${esc(r.model)}</small>`;
  box.classList.remove('hidden');
}

async function runIdentify(btn, useImage) {
  const name = $('#f-name').value.trim();
  if (useImage && !currentPhoto) return toast('Primero toma o sube una foto', 'error');
  if (!useImage && !name) return toast('Escribe primero el nombre o una descripción de la figura', 'error');
  const original = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Identificando...';
  try {
    const body = { name, series: $('#f-series').value, number: $('#f-number').value, category: $('#f-category').value };
    if (currentPhoto && currentPhoto.startsWith('data:')) body.image = currentPhoto;
    const r = await api('/ai/identify', { method: 'POST', body });
    applyIdentifyResult(r);
    toast('Figura identificada por Gemini', 'ok');
  } catch (e) { toast('Gemini: ' + e.message, 'error'); }
  finally { btn.disabled = false; btn.textContent = original; }
}

$('#btn-ai-identify').addEventListener('click', (e) => runIdentify(e.currentTarget, false));
$('#btn-ai-photo').addEventListener('click', (e) => runIdentify(e.currentTarget, true));

/* ============ Movimientos ============ */
async function loadMovements() {
  const type = $('#mov-filter-type').value;
  const movs = await api('/movements' + (type ? '?type=' + type : ''));
  const tb = $('#mov-table tbody');
  tb.innerHTML = movs.map((m) => `
    <tr>
      <td>${fmtDate(m.created_at)}</td>
      <td>${esc(m.funko_name || '—')}</td>
      <td><span class="badge ${m.type}">${m.type}</span></td>
      <td class="num">${m.quantity}</td>
      <td class="num">${m.stock_after}</td>
      <td>${esc(m.reason || '')}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty">Sin movimientos</td></tr>';
}
$('#mov-filter-type').addEventListener('change', loadMovements);
$('#btn-new-movement').addEventListener('click', async () => {
  const funkos = await api('/funkos');
  $('#m-funko').innerHTML = funkos.map((f) => `<option value="${f.id}">${esc(f.name)} (stock ${f.stock})</option>`).join('');
  $('#form-movement').reset();
  updateQtyLabel();
  $('#modal-movement').classList.remove('hidden');
});
$('#m-type').addEventListener('change', updateQtyLabel);
function updateQtyLabel() {
  const t = $('#m-type').value;
  $('#m-qty-label').firstChild.textContent = t === 'ajuste' ? 'Nuevo stock exacto ' : 'Cantidad ';
}
$('#form-movement').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/movements', { method: 'POST', body: {
      funko_id: Number($('#m-funko').value), type: $('#m-type').value,
      quantity: Number($('#m-quantity').value),
      unit_cost: $('#m-cost').value ? Number($('#m-cost').value) : null,
      reason: $('#m-reason').value,
    }});
    toast('Movimiento registrado', 'ok');
    closeModals(); loadMovements();
  } catch (e) { toast(e.message, 'error'); }
});

/* ============ Predicciones ============ */
async function loadPredictions() {
  try {
    const fc = await api('/stats/forecast?horizon=7&lookback=60');
    $('#pred-cards').innerHTML = `
      ${card('Ingreso previsto 7 días', money(fc.total_predicted), 'próxima semana', 'accent')}
      ${card('Media móvil diaria', money(fc.moving_average), 'últimos 7 días', '')}
      ${card('Tendencia', (fc.trend_slope >= 0 ? '↗ ' : '↘ ') + money(Math.abs(fc.trend_slope)) + '/día', fc.trend_slope >= 0 ? 'al alza' : 'a la baja', fc.trend_slope >= 0 ? 'ok' : 'warn')}
    `;
    renderBarChart($('#pred-forecast'), fc.forecast.map((f) => ({ label: f.day.slice(5), value: f.predicted_revenue })), (v) => money(v), true);

    const top = await api('/stats/top-sellers?days=30&limit=8');
    $('#pred-top').innerHTML = top.length
      ? top.map((t, i) => `<div class="list-item"><span>${i + 1}. ${esc(t.name)}</span><span><b>${t.units}</b> u. · ${money(t.revenue)}</span></div>`).join('')
      : '<div class="empty">Aún no hay ventas registradas</div>';

    const demand = await api('/stats/demand?horizon=14&lookback=90');
    $('#pred-demand tbody').innerHTML = demand.items.map((d) => `
      <tr>
        <td>${esc(d.name)} ${d.stockout_risk ? '<span class="badge risk">riesgo</span>' : ''}</td>
        <td class="num">${d.current_stock}</td>
        <td class="num">${d.daily_rate}</td>
        <td class="num">${d.predicted_demand}</td>
        <td class="num">${d.days_of_stock == null ? '—' : d.days_of_stock}</td>
        <td class="num">${d.recommended_restock > 0 ? `<b style="color:var(--warn)">${d.recommended_restock}</b>` : '0'}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">Sin datos</td></tr>';
  } catch (e) { toast(e.message, 'error'); }
}

/* ============ Logs ============ */
async function loadLogs() {
  const level = $('#log-filter-level').value;
  const logs = await api('/logs' + (level ? '?level=' + level : ''));
  $('#log-table tbody').innerHTML = logs.map((l) => `
    <tr>
      <td>${fmtDate(l.created_at)}</td>
      <td><span class="badge ${l.level}">${l.level}</span></td>
      <td>${esc(l.action)}</td>
      <td>${esc(l.message || '')}</td>
    </tr>`).join('') || '<tr><td colspan="4" class="empty">Sin registros</td></tr>';
}
$('#log-filter-level').addEventListener('change', loadLogs);

/* ============ Gráfico de barras ============ */
function renderBarChart(el, data, fmt = (v) => v, forecast = false) {
  const max = Math.max(1, ...data.map((d) => d.value));
  el.innerHTML = data.map((d) => `
    <div class="bar-col" title="${d.label}: ${fmt(d.value)}">
      <span class="bar-val">${d.value ? fmt(d.value) : ''}</span>
      <div class="bar ${forecast ? 'forecast' : ''}" style="height:${(d.value / max) * 100}%"></div>
      <span class="bar-label">${d.label}</span>
    </div>`).join('');
}
function fillDays(records, days, key) {
  const map = new Map(records.map((r) => [r.day, Number(r[key]) || 0]));
  const out = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({ label: iso.slice(5), value: map.get(iso) || 0 });
  }
  return out;
}

/* ============ Modales / helpers ============ */
$$('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModals));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));
function closeModals() { $$('.modal').forEach((m) => m.classList.add('hidden')); }

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ============ Inicio ============ */
loadDashboard();
