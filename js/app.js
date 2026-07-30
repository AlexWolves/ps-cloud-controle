// ===== STORAGE =====
const STORAGE_KEY = 'controle_cloud_data_v2';
const LEGACY_STORAGE_KEY = 'cloudv_manager_data';

function getDefaultData() {
    return { version: 2, clients: [] };
}

function loadData() {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
        try {
            const parsed = normalizeData(JSON.parse(raw));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
            return parsed;
        } catch(e) {
            console.warn('Falha ao carregar dados:', e);
        }
    }
    const data = getDefaultData();
    saveData(data);
    return data;
}

function normalizeData(data) {
    const clients = Array.isArray(data?.clients) ? data.clients : [];
    return {
        version: 2,
        clients: clients.map(client => ({
            ...client,
            email: client.email || '',
            activationDate: client.activationDate || client.createdAt || new Date().toISOString().slice(0,10),
            clientCode: client.clientCode || '',
            createdAt: client.createdAt || client.activationDate || new Date().toISOString().slice(0,10),
            vms: Array.isArray(client.vms) ? client.vms.map(vm => ({
                ...vm, user: vm.user || '', password: vm.password || '', observacao: vm.observacao || ''
            })) : []
        }))
    };
}

function saveData(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
function getClients() { return loadData().clients; }
function updateClients(clients) { const data = loadData(); data.clients = clients; saveData(data); }
function generateId() { return crypto?.randomUUID?.() || 'id_' + Date.now().toString(36) + Math.random().toString(36).substr(2,9); }

// ===== STATE =====
let currentPage = 'dashboard';
let currentClientId = null;
let editingClientId = null;
let editingVMId = null;
let confirmCallback = null;
let chartInstance = null;

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

// ===== NAVIGATION =====
function navigateTo(page, clientId = null) {
    currentPage = page;
    currentClientId = clientId;
    $$('.nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.page === page || (page === 'client-detail' && item.dataset.page === 'clients')) {
            item.classList.add('active');
        }
    });
    if (page === 'client-detail') {
        $$('.nav-item[data-page="clients"]').forEach(i => i.classList.add('active'));
    }
    $$('.page').forEach(p => p.classList.remove('active'));
    switch(page) {
        case 'dashboard': $('#page-dashboard').classList.add('active'); renderDashboard(); break;
        case 'clients': $('#page-clients').classList.add('active'); renderClientsTable(); break;
        case 'vms-all': $('#page-vms-all').classList.add('active'); renderAllVMsTable(); break;
        case 'client-detail': $('#page-client-detail').classList.add('active'); renderClientDetail(clientId); break;
    }
    if (window.innerWidth <= 900) $('#sidebar').classList.remove('open');
}

// ===== TOAST =====
function showToast(msg, type='success') {
    const container = $('#toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fas fa-${type==='success'?'circle-check':'circle-exclamation'}"></i> ${msg}`;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ===== MODALS =====
function openModal(id) { $(id).classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeModal(id) { $(id).classList.remove('open'); document.body.style.overflow = ''; }
function closeAllModals() { $$('.modal-overlay').forEach(m => m.classList.remove('open')); document.body.style.overflow = ''; }

// Client Modal
function openClientModal(client=null) {
    editingClientId = client?.id || null;
    $('#modalClientTitle').textContent = client ? 'Editar Cliente' : 'Novo Cliente';
    $('#clientId').value = client?.id || '';
    $('#clientName').value = client?.name || '';
    $('#clientEmail').value = client?.email || '';
    $('#clientPhone').value = client?.phone || '';
    $('#clientCompany').value = client?.company || '';
    $('#clientPlan').value = client?.plan || 'basic';
    $('#clientStatus').value = client?.status || 'active';
    $('#clientActivationDate').value = client?.activationDate || client?.createdAt || new Date().toISOString().slice(0,10);
    $('#clientCode').value = client?.clientCode || '';
    $('#clientNotes').value = client?.notes || '';
    openModal('#modalClientOverlay');
}
function closeClientModal() { closeModal('#modalClientOverlay'); $('#formClient').reset(); editingClientId = null; }

$('#formClient').addEventListener('submit', e => {
    e.preventDefault();
    const clients = getClients();
    const data = {
        id: editingClientId || generateId(),
        name: $('#clientName').value.trim(),
        email: $('#clientEmail').value.trim(),
        activationDate: $('#clientActivationDate').value,
        clientCode: $('#clientCode').value.trim(),
        phone: $('#clientPhone').value.trim(),
        company: $('#clientCompany').value.trim(),
        plan: $('#clientPlan').value,
        status: $('#clientStatus').value,
        notes: $('#clientNotes').value.trim(),
        createdAt: editingClientId ? clients.find(c=>c.id===editingClientId)?.createdAt || new Date().toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
        vms: editingClientId ? clients.find(c=>c.id===editingClientId)?.vms || [] : []
    };
    if (!data.name) { showToast('Nome do cliente obrigatório', 'error'); return; }
    if (editingClientId) {
        const idx = clients.findIndex(c=>c.id===editingClientId);
        if(idx!==-1) clients[idx] = data;
    } else clients.push(data);
    updateClients(clients);
    closeClientModal();
    showToast(editingClientId ? 'Cliente atualizado!' : 'Cliente criado!');
    refreshCurrentView();
});
$('#btnCancelClient').addEventListener('click', closeClientModal);
$('#modalClientClose').addEventListener('click', closeClientModal);
$('#modalClientOverlay').addEventListener('click', e => { if(e.target === $('#modalClientOverlay')) closeClientModal(); });

// VM Modal
function openVMModal(clientId, vm=null) {
    editingVMId = vm?.id || null;
    $('#modalVMTitle').textContent = vm ? 'Editar VM' : 'Nova VM';
    $('#vmId').value = vm?.id || '';
    $('#vmClientId').value = clientId;
    $('#vmName').value = vm?.name || '';
    $('#vmOS').value = vm?.os || 'Ubuntu 22.04';
    $('#vmStatus').value = vm?.status || 'online';
    $('#vmCPU').value = vm?.cpu || 8;
    $('#vmRAM').value = vm?.ram || 8;
    $('#vmDisk').value = vm?.disk || 120;
    $('#vmIP').value = vm?.ip || '';
    $('#vmPrice').value = vm?.price ?? 99.90;
    $('#vmUser').value = vm?.user || '';
    $('#vmPassword').value = vm?.password || '';
    $('#vmObservacao').value = vm?.observacao || '';
    openModal('#modalVMOverlay');
}
function closeVMModal() {
    closeModal('#modalVMOverlay');
    $('#formVM').reset();
    $('#vmUser').value = '';
    $('#vmPassword').value = '';
    $('#vmObservacao').value = '';
    editingVMId = null;
}

$('#formVM').addEventListener('submit', e => {
    e.preventDefault();
    const clients = getClients();
    const clientId = $('#vmClientId').value;
    const idx = clients.findIndex(c=>c.id===clientId);
    if(idx===-1) return;
    const vmData = {
        id: editingVMId || generateId(),
        name: $('#vmName').value.trim(),
        os: $('#vmOS').value,
        status: $('#vmStatus').value,
        cpu: parseInt($('#vmCPU').value)||8,
        ram: parseInt($('#vmRAM').value)||8,
        disk: parseInt($('#vmDisk').value)||120,
        ip: $('#vmIP').value.trim(),
        price: parseFloat($('#vmPrice').value)||0,
        user: $('#vmUser').value.trim(),
        password: $('#vmPassword').value.trim(),
        observacao: $('#vmObservacao').value.trim()
    };
    if(!vmData.name) { showToast('Identificação do terminal obrigatória','error'); return; }
    const vms = clients[idx].vms;
    if(editingVMId) {
        const vmIdx = vms.findIndex(v=>v.id===editingVMId);
        if(vmIdx!==-1) vms[vmIdx] = vmData;
    } else vms.push(vmData);
    updateClients(clients);
    closeVMModal();
    showToast(editingVMId ? 'Terminal atualizado!' : 'Terminal criado!');
    // Atualização instantânea: recarrega apenas o necessário e destaca a linha
    updateVMInCurrentView(vmData.id, clientId);
});
$('#btnCancelVM').addEventListener('click', closeVMModal);
$('#modalVMClose').addEventListener('click', closeVMModal);
$('#modalVMOverlay').addEventListener('click', e => { if(e.target === $('#modalVMOverlay')) closeVMModal(); });

// ===== GERADOR DE SENHA =====
function generateRandomPassword(length = 16) {
    const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%&*()-_=+[]{};:,.<>?';
    let password = '';
    password += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
    password += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
    password += '0123456789'[Math.floor(Math.random() * 10)];
    password += '!@#$%&*'[Math.floor(Math.random() * 8)];
    for (let i = password.length; i < length; i++) {
        password += charset[Math.floor(Math.random() * charset.length)];
    }
    return password.split('').sort(() => Math.random() - 0.5).join('');
}

$('#btnGeneratePassword').addEventListener('click', () => {
    const pass = generateRandomPassword();
    $('#vmPassword').value = pass;
    $('#vmPassword').focus();
    showToast('Senha gerada com sucesso!');
});

$('#btnCopyPassword').addEventListener('click', () => {
    const pass = $('#vmPassword').value;
    if (!pass) {
        showToast('Nenhuma senha para copiar', 'error');
        return;
    }
    navigator.clipboard.writeText(pass).then(() => {
        showToast('Senha copiada!');
    }).catch(() => {
        $('#vmPassword').select();
        document.execCommand('copy');
        showToast('Senha copiada!');
    });
});

// Confirm Modal
function openConfirmModal(title, msg, cb) {
    $('#modalConfirmTitle').textContent = title;
    $('#modalConfirmMessage').textContent = msg;
    confirmCallback = cb;
    openModal('#modalConfirmOverlay');
}
function closeConfirmModal() { closeModal('#modalConfirmOverlay'); confirmCallback = null; }
$('#btnConfirmOk').addEventListener('click', ()=>{ if(confirmCallback) confirmCallback(); closeConfirmModal(); });
$('#btnConfirmCancel').addEventListener('click', closeConfirmModal);
$('#modalConfirmClose').addEventListener('click', closeConfirmModal);
$('#modalConfirmOverlay').addEventListener('click', e=>{ if(e.target===$('#modalConfirmOverlay')) closeConfirmModal(); });

// Delete operations
function deleteClient(id) {
    openConfirmModal('Excluir cliente', 'Tem certeza? Todas as VMs serão perdidas.', () => {
        let clients = getClients().filter(c=>c.id!==id);
        updateClients(clients);
        showToast('Cliente excluído');
        navigateTo('clients');
    });
}
function deleteVM(clientId, vmId) {
    openConfirmModal('Excluir terminal', 'Confirma a exclusão da terminal?', () => {
        const clients = getClients();
        const idx = clients.findIndex(c=>c.id===clientId);
        if(idx!==-1) {
            clients[idx].vms = clients[idx].vms.filter(v=>v.id!==vmId);
            updateClients(clients);
            showToast('Terminal excluído');
            // Atualiza a view atual
            if (currentPage === 'client-detail' && currentClientId === clientId) {
                renderClientDetail(clientId);
            } else if (currentPage === 'vms-all') {
                renderAllVMsTable();
            } else if (currentPage === 'dashboard') {
                renderDashboard();
            }
        }
    });
}

// ===== ATUALIZAÇÃO INSTANTÂNEA DA VM NA VIEW ATUAL =====
function updateVMInCurrentView(vmId, clientId) {
    const clients = getClients();
    const client = clients.find(c=>c.id===clientId);
    if (!client) return;
    const vm = client.vms.find(v=>v.id===vmId);
    if (!vm) return;

    if (currentPage === 'client-detail' && currentClientId === clientId) {
        // Recarrega apenas a tabela de VMs do cliente (e info card)
        renderClientDetail(clientId);
        // Destaca a linha recém-editada
        highlightRow('clientVMsTableContainer', vmId);
    } else if (currentPage === 'vms-all') {
        renderAllVMsTable();
        highlightRow('allVMsTableContainer', vmId);
    } else if (currentPage === 'dashboard') {
        renderDashboard();
    } else {
        // Se estiver em outra página, apenas recarrega a view inteira
        refreshCurrentView();
    }
}

function highlightRow(tableContainerId, vmId) {
    const container = $(`#${tableContainerId}`);
    if (!container) return;
    // Pequeno delay para garantir que a tabela foi renderizada
    setTimeout(() => {
        const rows = container.querySelectorAll('tbody tr');
        for (let row of rows) {
            // O ID da VM pode estar armazenado como data attribute ou conseguimos identificar pela célula
            // Vamos adicionar data-vm-id na renderização das tabelas para facilitar
            if (row.dataset.vmId === vmId) {
                row.style.transition = 'background 0.3s';
                row.style.background = 'var(--accent-light)';
                setTimeout(() => { row.style.background = ''; }, 1500);
                break;
            }
        }
    }, 100);
}

// ===== RENDER DASHBOARD =====
function renderDashboard() {
    const clients = getClients();
    const allVMs = clients.flatMap(c => c.vms || []);
    const totalClients = clients.length;
    const activeClients = clients.filter(c => c.status === 'active').length;
    const inactiveClients = totalClients - activeClients;
    const totalVMs = allVMs.length;
    const online = allVMs.filter(v => v.status === 'online').length;
    const offline = allVMs.filter(v => v.status === 'offline').length;
    const pending = allVMs.filter(v => v.status === 'pending').length;
    const now = new Date();
    const monthKey = now.toISOString().slice(0, 7);
    const monthActivations = clients.filter(c => (c.activationDate || c.createdAt || '').slice(0,7) === monthKey).length;
    const onlinePercent = totalVMs ? Math.round((online / totalVMs) * 100) : 0;

    $('#dashboardCards').innerHTML = `
        <div class="stat-card"><div class="stat-icon blue"><i class="fas fa-users"></i></div><div class="stat-info"><p>Total de Clientes</p><h3>${totalClients}</h3><div class="stat-sub"><span class="ok">Ativos: ${activeClients}</span> &nbsp; <span class="bad">Inativos: ${inactiveClients}</span></div></div></div>
        <div class="stat-card"><div class="stat-icon green"><i class="fas fa-desktop"></i></div><div class="stat-info"><p>Total de Terminais</p><h3>${totalVMs}</h3><div class="stat-sub"><span class="ok">Ativos: ${online}</span> &nbsp; <span class="bad">Outros: ${offline + pending}</span></div></div></div>
        <div class="stat-card"><div class="stat-icon yellow"><i class="fas fa-circle-check"></i></div><div class="stat-info"><p>Terminais Online</p><h3>${online}</h3><div class="stat-sub"><span class="ok">${onlinePercent}% do total</span></div></div></div>
        <div class="stat-card"><div class="stat-icon purple"><i class="fas fa-calendar-check"></i></div><div class="stat-info"><p>Ativações (Mês)</p><h3>${monthActivations}</h3><div class="stat-sub">Este mês</div></div></div>
    `;

    if (chartInstance) chartInstance.destroy();
    const ctx = document.getElementById('vmStatusChart')?.getContext('2d');
    if (ctx) {
        chartInstance = new Chart(ctx, {
            type: 'doughnut',
            data: { labels: ['Online', 'Offline', 'Pendente'], datasets: [{ data: totalVMs ? [online, offline, pending] : [1], backgroundColor: totalVMs ? ['#4ec65d','#ef443b','#ffc21a'] : ['#263b4e'], borderColor: '#142333', borderWidth: 2 }] },
            options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { display: false }, tooltip: { enabled: totalVMs > 0 } } }
        });
    }
    const statuses = [
        {label:'Online', value:online, color:'#4ec65d'},
        {label:'Offline', value:offline, color:'#ef443b'},
        {label:'Pendente', value:pending, color:'#ffc21a'}
    ];
    $('#vmStatusLegend').innerHTML = statuses.map(s => `<div class="legend-row"><span class="legend-dot" style="background:${s.color}"></span><strong>${s.label}</strong><span>${s.value} (${totalVMs ? Math.round(s.value/totalVMs*100) : 0}%)</span></div>`).join('');
    $('#vmStatusTotal').textContent = `Total: ${totalVMs} terminais`;

    const recent = [...clients].sort((a,b) => (b.activationDate || b.createdAt || '').localeCompare(a.activationDate || a.createdAt || '')).slice(0,5);
    let html = `<table><thead><tr><th>Cliente</th><th>Data Ativação</th><th>Terminais</th><th>Plano</th><th>Status</th></tr></thead><tbody>`;
    if (!recent.length) html += '<tr class="empty-row"><td colspan="5">Nenhum cliente cadastrado</td></tr>';
    else recent.forEach(c => {
        html += `<tr><td><strong>${escapeHTML(c.name)}</strong></td><td>${formatDate(c.activationDate || c.createdAt)}</td><td>${c.vms.length}</td><td><span class="badge badge-plan badge-${c.plan}">${escapeHTML(planLabel(c.plan))}</span></td><td><span class="badge badge-${c.status}">${c.status === 'active' ? 'Ativo' : 'Inativo'}</span></td></tr>`;
    });
    html += '</tbody></table>';
    $('#recentClientsTable').innerHTML = html;

    const planKeys = ['basic','pro','enterprise','custom'];
    const planCounts = planKeys.map(key => ({ key, count: clients.filter(c => c.plan === key).reduce((sum,c) => sum + c.vms.length, 0) }));
    const maxPlan = Math.max(1, ...planCounts.map(p => p.count));
    $('#planDistribution').innerHTML = planCounts.map(p => `<div class="plan-row"><span class="plan-name">${planLabel(p.key)}</span><div class="plan-bar"><div class="plan-fill" style="width:${p.count/maxPlan*100}%"></div></div><span class="plan-value">${p.count} (${totalVMs ? Math.round(p.count/totalVMs*100) : 0}%)</span></div>`).join('');
    $('#planTotal').textContent = `Total: ${totalVMs} terminais`;

    $('#btnViewAllClients').onclick = () => navigateTo('clients');
    $('#quickNewClient').onclick = () => openClientModal();
    $('#quickManageClients').onclick = () => navigateTo('clients');
    $('#quickManageTerminals').onclick = () => navigateTo('vms-all');
    $('#quickNewTerminal').onclick = () => {
        if (clients.length === 1) openVMModal(clients[0].id);
        else {
            navigateTo('clients');
            showToast(clients.length ? 'Abra um cliente para cadastrar o terminal.' : 'Cadastre primeiro um cliente.', 'error');
        }
    };
}

function planLabel(plan) {
    return ({basic:'Basic', pro:'Premium', enterprise:'Profissional', custom:'Enterprise'})[plan] || plan || '-';
}

function updateClock() {
    const now = new Date();
    const dateEl = $('#currentDate');
    const timeEl = $('#currentTime');
    if (dateEl) dateEl.textContent = now.toLocaleDateString('pt-BR');
    if (timeEl) timeEl.textContent = now.toLocaleTimeString('pt-BR');
}

// ===== RENDER CLIENTS (com ordenação) =====
let clientsSort = { key: 'name', dir: 'asc' };
function renderClientsTable(filter='') {
    let clients = getClients();
    if(filter) {
        const f = filter.toLowerCase();
        clients = clients.filter(c=> c.name.toLowerCase().includes(f) || c.email.toLowerCase().includes(f) || (c.company||'').toLowerCase().includes(f));
    }
    clients = sortTableData(clients, clientsSort.key, clientsSort.dir);
    let html = `<table><thead><tr>
        <th data-sort="name" class="${clientsSort.key==='name'?'sorted':''}">Cliente <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="email">Email <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="company">Empresa <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="plan">Plano <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="status">Status <i class="fas fa-sort sort-icon"></i></th>
        <th>VMs</th>
        <th data-sort="createdAt">Desde <i class="fas fa-sort sort-icon"></i></th>
        <th>Ações</th>
    </tr></thead><tbody>`;
    if(!clients.length) html += '<tr class="empty-row"><td colspan="8">Nenhum cliente encontrado.</td></tr>';
    else clients.forEach(c=>{
        html += `<tr>
            <td><strong>${escapeHTML(c.name)}</strong></td>
            <td>${escapeHTML(c.email)}</td>
            <td>${escapeHTML(c.company||'-')}</td>
            <td><span class="badge badge-plan">${c.plan}</span></td>
            <td><span class="badge badge-${c.status}">${c.status==='active'?'Ativo':'Inativo'}</span></td>
            <td>${c.vms.length} (${c.vms.filter(v=>v.status==='online').length} on)</td>
            <td>${formatDate(c.createdAt)}</td>
            <td><div class="actions">
                <button class="btn btn-outline btn-sm" onclick="navigateTo('client-detail','${c.id}')"><i class="fas fa-server"></i> VMs</button>
                <button class="btn btn-outline btn-sm" onclick="openClientModal(getClients().find(x=>x.id==='${c.id}'))"><i class="fas fa-edit"></i></button>
                <button class="btn btn-outline btn-sm" style="color:var(--red)" onclick="deleteClient('${c.id}')"><i class="fas fa-trash"></i></button>
            </div></td>
        </tr>`;
    });
    html += '</tbody></table>';
    $('#clientsTableContainer').innerHTML = html;
    attachSortEvents('#clientsTableContainer', (key, dir) => { clientsSort = {key, dir}; renderClientsTable($('#searchClients').value); });
}

// ===== RENDER ALL VMs (com ordenação e data-vm-id) =====
let allVMsSort = { key: 'name', dir: 'asc' };
function renderAllVMsTable(filter='') {
    const clients = getClients();
    let vms = [];
    clients.forEach(c => c.vms.forEach(v => vms.push({...v, clientName: c.name, clientId: c.id})));
    if(filter) {
        const f = filter.toLowerCase();
        vms = vms.filter(v=> v.name.toLowerCase().includes(f) || (v.ip||'').toLowerCase().includes(f) || v.clientName.toLowerCase().includes(f));
    }
    vms = sortTableData(vms, allVMsSort.key, allVMsSort.dir);
    let html = `<table><thead><tr>
        <th data-sort="name" class="${allVMsSort.key==='name'?'sorted':''}">VM <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="clientName">Cliente <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="os">SO <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="cpu">CPU <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="ram">RAM <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="disk">Disco <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="ip">IP <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="status">Status <i class="fas fa-sort sort-icon"></i></th>
        <th data-sort="price">Preço <i class="fas fa-sort sort-icon"></i></th>
        <th>Uso</th>
        <th>Ações</th>
    </tr></thead><tbody>`;
    if(!vms.length) html += '<tr class="empty-row"><td colspan="11">Nenhum terminal.</td></tr>';
    else vms.forEach(v=>{
        const uso = v.observacao ? `<i class="fas fa-sticky-note" style="color:var(--accent)"></i> ` + escapeHTML(v.observacao.substring(0,20)) + (v.observacao.length>20?'…':'') : '-';
        html += `<tr data-vm-id="${v.id}">
            <td><strong>${escapeHTML(v.name)}</strong></td><td>${escapeHTML(v.clientName)}</td><td>${escapeHTML(v.os)}</td>
            <td>${v.cpu} vCPU</td><td>${v.ram} GB</td><td>${v.disk} GB</td>
            <td><code>${escapeHTML(v.ip||'N/A')}</code></td>
            <td><span class="badge badge-${v.status}">${v.status}</span></td>
            <td>R$ ${(v.price||0).toFixed(2)}</td>
            <td title="${escapeHTML(v.observacao || '')}">${uso}</td>
            <td><div class="actions">
                <button class="btn btn-outline btn-sm" onclick="navigateTo('client-detail','${v.clientId}')"><i class="fas fa-user"></i></button>
                <button class="btn btn-outline btn-sm" onclick="openVMModal('${v.clientId}', getClients().find(c=>c.id==='${v.clientId}').vms.find(x=>x.id==='${v.id}'))"><i class="fas fa-edit"></i></button>
                <button class="btn btn-outline btn-sm" style="color:var(--red)" onclick="deleteVM('${v.clientId}','${v.id}')"><i class="fas fa-trash"></i></button>
            </div></td>
        </tr>`;
    });
    html += '</tbody></table>';
    $('#allVMsTableContainer').innerHTML = html;
    attachSortEvents('#allVMsTableContainer', (key, dir) => { allVMsSort = {key, dir}; renderAllVMsTable($('#searchVMs').value); });
}

// ===== RENDER CLIENT DETAIL (com data-vm-id) =====
function renderClientDetail(clientId) {
    const clients = getClients();
    const client = clients.find(c=>c.id===clientId);
    if(!client) { navigateTo('clients'); return; }
    $('#clientDetailTitle').innerHTML = `<i class="fas fa-user"></i> ${escapeHTML(client.name)}`;
    const revenue = client.vms.reduce((s,v)=>s+(v.price||0),0);
    $('#clientInfoCard').innerHTML = `
        <div class="info-item"><span class="info-label">Código</span><span class="info-value">${escapeHTML(client.clientCode||'-')}</span></div>
        <div class="info-item"><span class="info-label">Email</span><span class="info-value">${escapeHTML(client.email)}</span></div>
        <div class="info-item"><span class="info-label">Telefone</span><span class="info-value">${escapeHTML(client.phone||'-')}</span></div>
        <div class="info-item"><span class="info-label">Empresa</span><span class="info-value">${escapeHTML(client.company||'-')}</span></div>
        <div class="info-item"><span class="info-label">Plano</span><span class="info-value"><span class="badge badge-plan">${client.plan}</span></span></div>
        <div class="info-item"><span class="info-label">Status</span><span class="info-value"><span class="badge badge-${client.status}">${client.status==='active'?'Ativo':'Inativo'}</span></span></div>
        <div class="info-item"><span class="info-label">Ativação</span><span class="info-value">${formatDate(client.activationDate || client.createdAt)}</span></div>
        <div class="info-item"><span class="info-label">Total Terminais</span><span class="info-value">${client.vms.length}</span></div>
        <div class="info-item"><span class="info-label">Custo mensal</span><span class="info-value" style="color:var(--orange)">R$ ${revenue.toFixed(2)}</span></div>
        ${client.notes ? `<div class="info-item" style="flex-basis:100%"><span class="info-label">Notas</span><span class="info-value">${escapeHTML(client.notes)}</span></div>` : ''}
    `;
    // VMs table
    let vms = client.vms;
    let html = `<table><thead><tr>
        <th>Terminal</th><th>Usuário</th><th>Senha</th><th>SO</th><th>CPU</th><th>RAM</th><th>Disco</th><th>IP</th><th>Status</th><th>Preço</th><th>Uso</th><th>Ações</th>
    </tr></thead><tbody>`;
    if(!vms.length) html += '<tr class="empty-row"><td colspan="12">Nenhum terminal.</td></tr>';
    else vms.forEach(v=>{
        const uso = v.observacao ? `<i class="fas fa-sticky-note" style="color:var(--accent)"></i> ` + escapeHTML(v.observacao.substring(0,20)) + (v.observacao.length>20?'…':'') : '-';
        html += `<tr data-vm-id="${v.id}">
            <td><strong>${escapeHTML(v.name)}</strong></td>
            <td>${escapeHTML(v.user||'-')}</td>
            <td><div class="password-cell"><span class="masked-password">••••••••</span><button class="btn btn-icon btn-outline" title="Copiar senha" onclick="copyVMPassword('${client.id}','${v.id}')"><i class="fas fa-copy"></i></button></div></td>
            <td>${escapeHTML(v.os)}</td>
            <td>${v.cpu} vCPU</td><td>${v.ram} GB</td><td>${v.disk} GB</td>
            <td><code>${escapeHTML(v.ip||'N/A')}</code></td>
            <td><span class="badge badge-${v.status}">${v.status}</span></td>
            <td>R$ ${(v.price||0).toFixed(2)}</td>
            <td title="${escapeHTML(v.observacao || '')}">${uso}</td>
            <td><div class="actions">
                <button class="btn btn-outline btn-sm" onclick="openVMModal('${client.id}', getClients().find(c=>c.id==='${client.id}').vms.find(x=>x.id==='${v.id}'))"><i class="fas fa-edit"></i></button>
                <button class="btn btn-outline btn-sm" style="color:var(--red)" onclick="deleteVM('${client.id}','${v.id}')"><i class="fas fa-trash"></i></button>
            </div></td>
        </tr>`;
    });
    html += '</tbody></table>';
    $('#clientVMsTableContainer').innerHTML = html;
    $('#btnAddVM').onclick = () => openVMModal(client.id);
}

// ===== SORTING =====
function sortTableData(array, key, direction) {
    return [...array].sort((a,b) => {
        let valA = a[key] ?? '', valB = b[key] ?? '';
        if (typeof valA === 'string') valA = valA.toLowerCase();
        if (typeof valB === 'string') valB = valB.toLowerCase();
        if (valA < valB) return direction === 'asc' ? -1 : 1;
        if (valA > valB) return direction === 'asc' ? 1 : -1;
        return 0;
    });
}

function attachSortEvents(containerSelector, callback) {
    const container = $(containerSelector);
    if(!container) return;
    container.querySelectorAll('th[data-sort]').forEach(th => {
        th.onclick = () => {
            const key = th.dataset.sort;
            const currentDir = th.classList.contains('sorted') ? (th.querySelector('.sort-icon')?.classList.contains('fa-sort-up') ? 'asc' : 'desc') : 'asc';
            const newDir = currentDir === 'asc' ? 'desc' : 'asc';
            container.querySelectorAll('th').forEach(h => { h.classList.remove('sorted'); const icon = h.querySelector('.sort-icon'); if(icon) { icon.className = 'fas fa-sort sort-icon'; } });
            th.classList.add('sorted');
            const icon = th.querySelector('.sort-icon');
            if(icon) icon.className = `fas fa-sort-${newDir==='asc'?'up':'down'} sort-icon`;
            callback(key, newDir);
        };
    });
}

// ===== REFRESH GENÉRICO (usado para clientes e exclusões) =====
function refreshCurrentView() {
    if(currentPage==='dashboard') renderDashboard();
    else if(currentPage==='clients') renderClientsTable();
    else if(currentPage==='vms-all') renderAllVMsTable();
    else if(currentPage==='client-detail') renderClientDetail(currentClientId);
}

// ===== EXPORT / IMPORT =====
function exportData() {
    const data = loadData();
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cloudv_backup_${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exportado!');
}

function importData(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const imported = JSON.parse(e.target.result);
            if (!imported.clients || !Array.isArray(imported.clients)) throw new Error('Formato inválido');
            for (let c of imported.clients) {
                if (!c.id || !c.name || !Array.isArray(c.vms)) throw new Error('Estrutura de cliente inválida');
            }
            openConfirmModal('Importar dados', 'Isso substituirá todos os dados atuais. Continuar?', () => {
                saveData(normalizeData(imported));
                showToast('Dados importados com sucesso!');
                navigateTo('dashboard');
            });
        } catch(err) {
            showToast('Arquivo inválido: ' + err.message, 'error');
        }
    };
    reader.readAsText(file);
}

// ===== UTILS =====
function copyText(text, successMessage='Copiado!') {
    if (!text) { showToast('Nenhuma informação para copiar', 'error'); return; }
    navigator.clipboard?.writeText(text).then(() => showToast(successMessage)).catch(() => {
        const area = document.createElement('textarea'); area.value = text; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); showToast(successMessage);
    });
}
function copyVMPassword(clientId, vmId) {
    const client = getClients().find(c => c.id === clientId);
    const vm = client?.vms?.find(v => v.id === vmId);
    copyText(vm?.password || '', 'Senha copiada!');
}
function escapeHTML(str) { const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }
function formatDate(d) { if(!d) return '-'; const [y,m,day] = d.split('-'); return `${day}/${m}/${y}`; }
function formatCurrency(value) { return Number(value || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }

// ===== EVENT LISTENERS =====
$$('.nav-item').forEach(item => item.addEventListener('click', e => {
    e.preventDefault();
    const page = item.dataset.page;
    if(page==='dashboard') navigateTo('dashboard');
    else if(page==='clients') navigateTo('clients');
    else if(page==='vms-all') navigateTo('vms-all');
}));
$('#btnAddClient').addEventListener('click', () => openClientModal());
$('#btnBackToClients').addEventListener('click', () => navigateTo('clients'));
$('#searchClients').addEventListener('input', e => renderClientsTable(e.target.value.toLowerCase()));
$('#searchVMs').addEventListener('input', e => renderAllVMsTable(e.target.value.toLowerCase()));
$('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#btnExport').addEventListener('click', exportData);
$('#btnImport').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', e => { if(e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; });
document.addEventListener('keydown', e => { if(e.key==='Escape') closeAllModals(); });
document.addEventListener('click', e => {
    if(window.innerWidth<=900 && !$('#sidebar').contains(e.target) && !$('#menuToggle').contains(e.target) && $('#sidebar').classList.contains('open')) {
        $('#sidebar').classList.remove('open');
    }
});

// ===== INIT =====
function init() {
    loadData();
    navigateTo('dashboard');
}
document.addEventListener('DOMContentLoaded', init);

updateClock();
setInterval(updateClock, 1000);
