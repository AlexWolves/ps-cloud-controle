const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'database', 'pscloud.db');
const DB_DIR = path.dirname(DB_PATH);
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DB_DIR, 'backups');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
fs.mkdirSync(DB_DIR,{recursive:true});
fs.mkdirSync(BACKUP_DIR,{recursive:true});

let db;
function hashPassword(password){const salt=crypto.randomBytes(16).toString('hex');const hash=crypto.scryptSync(password,salt,64).toString('hex');return `${salt}:${hash}`;}
function verifyPassword(password,stored){try{const [salt,hash]=stored.split(':');return crypto.timingSafeEqual(crypto.scryptSync(password,salt,64),Buffer.from(hash,'hex'));}catch{return false;}}
function openDb(){if(db)try{db.close();}catch{} db=new DatabaseSync(DB_PATH); db.exec(`
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,login TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','operator')) DEFAULT 'operator',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT DEFAULT '',phone TEXT DEFAULT '',company TEXT DEFAULT '',plan TEXT DEFAULT 'basic',status TEXT DEFAULT 'active',notes TEXT DEFAULT '',activation_date TEXT,client_code TEXT DEFAULT '',created_at TEXT);
CREATE TABLE IF NOT EXISTS vms(id TEXT PRIMARY KEY,client_id TEXT NOT NULL,name TEXT NOT NULL,os TEXT DEFAULT '',status TEXT DEFAULT 'online',cpu INTEGER DEFAULT 0,ram INTEGER DEFAULT 0,disk INTEGER DEFAULT 0,ip TEXT DEFAULT '',price REAL DEFAULT 0,user_name TEXT DEFAULT '',password TEXT DEFAULT '',observacao TEXT DEFAULT '',FOREIGN KEY(client_id) REFERENCES clients(id) ON DELETE CASCADE);
`); if(!db.prepare('SELECT COUNT(*) n FROM users').get().n) db.prepare('INSERT INTO users(name,login,password_hash,role,active) VALUES(?,?,?,?,1)').run('Administrador','admin',hashPassword('admin123'),'admin');}
openDb();

const sessions=new Map();
function cookieMap(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));}
function sessionFrom(req){const token=cookieMap(req).pscloud_session;if(!token)return null;const s=sessions.get(token);if(!s||s.expires<Date.now()){sessions.delete(token);return null;}return s;}
function currentUser(req){const s=sessionFrom(req);if(!s)return null;return db.prepare('SELECT id,name,login,role,active FROM users WHERE id=?').get(s.userId)||null;}
function sendJson(res,status,obj,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(obj));}
function sendText(res,status,text,ctype='text/plain; charset=utf-8',headers={}){res.writeHead(status,{'Content-Type':ctype,...headers});res.end(text);}
function readBody(req,limit=100*1024*1024){return new Promise((resolve,reject)=>{const chunks=[];let n=0;req.on('data',c=>{n+=c.length;if(n>limit){reject(new Error('Arquivo muito grande'));req.destroy();}else chunks.push(c);});req.on('end',()=>resolve(Buffer.concat(chunks)));req.on('error',reject);});}
function requireAuth(req,res){const u=currentUser(req);if(!u||!u.active){sendJson(res,401,{error:'Não autenticado'});return null;}return u;}
function requireAdmin(req,res){const u=requireAuth(req,res);if(!u)return null;if(u.role!=='admin'){sendJson(res,403,{error:'Acesso restrito ao administrador'});return null;}return u;}
function backupName(){return `pscloud-backup-${new Date().toISOString().replace(/[:.]/g,'-')}.db`;}
function createSafetyBackup(){db.exec('PRAGMA wal_checkpoint(FULL)');const file=path.join(BACKUP_DIR,backupName());fs.copyFileSync(DB_PATH,file);return file;}

async function api(req,res,url){
  try{
    if(req.method==='POST'&&url.pathname==='/api/login'){
      const body=JSON.parse((await readBody(req,1024*1024)).toString()||'{}');const user=db.prepare('SELECT * FROM users WHERE login=? COLLATE NOCASE').get(String(body.login||'').trim());
      if(!user||!user.active||!verifyPassword(String(body.password||''),user.password_hash))return sendJson(res,401,{error:'Usuário ou senha inválidos'});
      const token=crypto.randomBytes(32).toString('hex');sessions.set(token,{userId:user.id,expires:Date.now()+12*60*60*1000});return sendJson(res,200,{ok:true},{'Set-Cookie':`pscloud_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`});
    }
    if(req.method==='POST'&&url.pathname==='/api/logout'){const token=cookieMap(req).pscloud_session;if(token)sessions.delete(token);return sendJson(res,200,{ok:true},{'Set-Cookie':'pscloud_session=; HttpOnly; Path=/; Max-Age=0'});}
    if(url.pathname==='/api/me'&&req.method==='GET'){const u=requireAuth(req,res);if(u)return sendJson(res,200,u);return;}
    if(url.pathname==='/api/data'&&req.method==='GET'){
      if(!requireAuth(req,res))return;const clients=db.prepare('SELECT * FROM clients ORDER BY created_at DESC').all().map(c=>({id:c.id,name:c.name,email:c.email,phone:c.phone,company:c.company,plan:c.plan,status:c.status,notes:c.notes,activationDate:c.activation_date,clientCode:c.client_code,createdAt:c.created_at,vms:db.prepare('SELECT * FROM vms WHERE client_id=? ORDER BY rowid').all(c.id).map(v=>({id:v.id,name:v.name,os:v.os,status:v.status,cpu:v.cpu,ram:v.ram,disk:v.disk,ip:v.ip,price:v.price,user:v.user_name,password:v.password,observacao:v.observacao}))}));return sendJson(res,200,{version:2,clients});
    }
    if(url.pathname==='/api/data'&&req.method==='PUT'){
      if(!requireAuth(req,res))return;const data=JSON.parse((await readBody(req,10*1024*1024)).toString()||'{}');if(!Array.isArray(data.clients))return sendJson(res,400,{error:'Dados inválidos'});
      db.exec('BEGIN');try{db.exec('DELETE FROM vms;DELETE FROM clients;');const ci=db.prepare('INSERT INTO clients(id,name,email,phone,company,plan,status,notes,activation_date,client_code,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');const vi=db.prepare('INSERT INTO vms(id,client_id,name,os,status,cpu,ram,disk,ip,price,user_name,password,observacao) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');for(const c of data.clients){ci.run(c.id,c.name,c.email||'',c.phone||'',c.company||'',c.plan||'basic',c.status||'active',c.notes||'',c.activationDate||'',c.clientCode||'',c.createdAt||new Date().toISOString().slice(0,10));for(const v of(c.vms||[]))vi.run(v.id,c.id,v.name,v.os||'',v.status||'online',Number(v.cpu)||0,Number(v.ram)||0,Number(v.disk)||0,v.ip||'',Number(v.price)||0,v.user||'',v.password||'',v.observacao||'');}db.exec('COMMIT');return sendJson(res,200,{ok:true});}catch(e){db.exec('ROLLBACK');throw e;}
    }
    if(url.pathname==='/api/users'&&req.method==='GET'){if(!requireAdmin(req,res))return;return sendJson(res,200,db.prepare('SELECT id,name,login,role,active,created_at FROM users ORDER BY name').all());}
    if(url.pathname==='/api/users'&&req.method==='POST'){if(!requireAdmin(req,res))return;const b=JSON.parse((await readBody(req,1024*1024)).toString()||'{}');if(!b.name||!b.login||!b.password)return sendJson(res,400,{error:'Nome, login e senha são obrigatórios'});try{const r=db.prepare('INSERT INTO users(name,login,password_hash,role,active) VALUES(?,?,?,?,?)').run(b.name.trim(),b.login.trim(),hashPassword(b.password),b.role==='admin'?'admin':'operator',b.active?1:0);return sendJson(res,200,{id:Number(r.lastInsertRowid)});}catch(e){return sendJson(res,400,{error:e.message.includes('UNIQUE')?'Este login já existe':e.message});}}
    const um=url.pathname.match(/^\/api\/users\/(\d+)$/);
    if(um&&req.method==='PUT'){const me=requireAdmin(req,res);if(!me)return;const id=Number(um[1]),b=JSON.parse((await readBody(req,1024*1024)).toString()||'{}');if(!b.name||!b.login)return sendJson(res,400,{error:'Nome e login são obrigatórios'});if(id===me.id&&!b.active)return sendJson(res,400,{error:'Você não pode desativar seu próprio usuário'});try{if(b.password)db.prepare('UPDATE users SET name=?,login=?,password_hash=?,role=?,active=? WHERE id=?').run(b.name.trim(),b.login.trim(),hashPassword(b.password),b.role==='admin'?'admin':'operator',b.active?1:0,id);else db.prepare('UPDATE users SET name=?,login=?,role=?,active=? WHERE id=?').run(b.name.trim(),b.login.trim(),b.role==='admin'?'admin':'operator',b.active?1:0,id);return sendJson(res,200,{ok:true});}catch(e){return sendJson(res,400,{error:e.message.includes('UNIQUE')?'Este login já existe':e.message});}}
    if(um&&req.method==='DELETE'){const me=requireAdmin(req,res);if(!me)return;const id=Number(um[1]);if(id===me.id)return sendJson(res,400,{error:'Você não pode excluir seu próprio usuário'});const t=db.prepare('SELECT role,active FROM users WHERE id=?').get(id);if(!t)return sendJson(res,404,{error:'Usuário não encontrado'});if(t.role==='admin'&&t.active&&db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1").get().n<=1)return sendJson(res,400,{error:'Não é possível excluir o último administrador ativo'});db.prepare('DELETE FROM users WHERE id=?').run(id);return sendJson(res,200,{ok:true});}
    if(url.pathname==='/api/backup/download'&&req.method==='GET'){if(!requireAdmin(req,res))return;const file=createSafetyBackup();res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${path.basename(file)}"`,'Content-Length':fs.statSync(file).size});return fs.createReadStream(file).pipe(res);}
    if(url.pathname==='/api/backup/restore'&&req.method==='POST'){if(!requireAdmin(req,res))return;const body=await readBody(req);if(body.length<100)return sendJson(res,400,{error:'Arquivo de backup inválido'});const safety=createSafetyBackup();try{db.close();fs.writeFileSync(DB_PATH,body);openDb();return sendJson(res,200,{ok:true});}catch(e){try{fs.copyFileSync(safety,DB_PATH);openDb();}catch{}return sendJson(res,400,{error:'Não foi possível restaurar: '+e.message});}}
    if(url.pathname==='/api/reset'&&req.method==='POST'){if(!requireAdmin(req,res))return;createSafetyBackup();db.exec('BEGIN;DELETE FROM vms;DELETE FROM clients;COMMIT;');return sendJson(res,200,{ok:true});}
    return sendJson(res,404,{error:'Rota não encontrada'});
  }catch(e){console.error(e);return sendJson(res,500,{error:e.message||'Erro interno'});}
}

const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon'};
function staticFile(req,res,url){let pathname=decodeURIComponent(url.pathname);if(pathname==='/'||pathname==='/index.html'){if(!currentUser(req))return sendText(res,302,'', 'text/plain',{'Location':'/login.html'});pathname='/index.html';}const file=path.normalize(path.join(PUBLIC,pathname));if(!file.startsWith(PUBLIC))return sendText(res,403,'Proibido');if(!fs.existsSync(file)||!fs.statSync(file).isFile())return sendText(res,404,'Não encontrado');res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}

http.createServer((req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);
  if(url.pathname==='/health')return sendJson(res,200,{ok:true,service:'ps-cloud-controle'});
  if(url.pathname.startsWith('/api/'))return api(req,res,url);
  return staticFile(req,res,url);
}).listen(PORT,HOST,()=>console.log(`PS Cloud Controle aberto em http://${HOST}:${PORT}`));
