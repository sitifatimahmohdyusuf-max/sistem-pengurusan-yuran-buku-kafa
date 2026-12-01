const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'kafa.db');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

const classes = ['Tahun 1','Tahun 2','Tahun 3','Tahun 4A','Tahun 4B','Tahun 5A','Tahun 5B','Tahun 6'];
const sessions = new Map();
const money = n => Math.max(0, Math.round(Number(n) || 0));
const shortClass = value => String(value).replace('Tahun ', '');
function tableHasColumn(table, column) { return db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === column); }
function migrate() {
 db.exec(`
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,nama TEXT NOT NULL,username TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('pentadbir','bendahari','guru')),boleh_rekod INTEGER NOT NULL DEFAULT 1,aktif INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS user_classes(user_id INTEGER NOT NULL,kelas TEXT NOT NULL,PRIMARY KEY(user_id,kelas),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS settings(kunci TEXT PRIMARY KEY,nilai TEXT);
 CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT,nama TEXT NOT NULL,ic TEXT NOT NULL,kelas TEXT NOT NULL,jenis TEXT NOT NULL CHECK(jenis IN ('Baharu','Sedia Ada')),tahun TEXT NOT NULL,UNIQUE(ic,tahun));
 CREATE TABLE IF NOT EXISTS fee_items(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT UNIQUE,label TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('Yuran','Buku')),price_cents INTEGER NOT NULL DEFAULT 0,classes TEXT NOT NULL DEFAULT '*',types TEXT NOT NULL DEFAULT '*',default_quantity INTEGER NOT NULL DEFAULT 1,editable INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS student_items(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL,fee_item_id INTEGER NOT NULL,label TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('Yuran','Buku')),unit_price_cents INTEGER NOT NULL,quantity INTEGER NOT NULL DEFAULT 1,wanted INTEGER NOT NULL DEFAULT 1,FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY AUTOINCREMENT,student_id INTEGER NOT NULL,amount_cents INTEGER NOT NULL,date TEXT NOT NULL,method TEXT NOT NULL,catatan TEXT,receipt_no TEXT UNIQUE NOT NULL,recorded_by INTEGER,status TEXT NOT NULL DEFAULT 'aktif',cancel_reason TEXT,cancel_date TEXT,FOREIGN KEY(student_id) REFERENCES students(id),FOREIGN KEY(recorded_by) REFERENCES users(id));
 CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,action TEXT NOT NULL,detail TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS idx_students_year ON students(tahun); CREATE INDEX IF NOT EXISTS idx_students_class ON students(kelas); CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
 `);
 // Upgrade older database layouts in place; no student or payment data is deleted.
 if (!tableHasColumn('student_items','wanted')) db.exec('ALTER TABLE student_items ADD COLUMN wanted INTEGER NOT NULL DEFAULT 1');
 if (!tableHasColumn('payments','status')) db.exec("ALTER TABLE payments ADD COLUMN status TEXT NOT NULL DEFAULT 'aktif'");
 if (!tableHasColumn('payments','cancel_reason')) db.exec('ALTER TABLE payments ADD COLUMN cancel_reason TEXT');
 if (!tableHasColumn('payments','cancel_date')) db.exec('ALTER TABLE payments ADD COLUMN cancel_date TEXT');
 if (!db.prepare('SELECT id FROM users WHERE role=? LIMIT 1').get('pentadbir')) {
  db.prepare('INSERT INTO users(nama,username,password_hash,role) VALUES(?,?,?,?)').run('Pentadbir','admin',bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'TukarSega11',10),'pentadbir');
 }
 if (!db.prepare('SELECT COUNT(*) n FROM fee_items').get().n) {
  const items = [
   ['pendaftaran','Pendaftaran','Yuran',1000,'*','Baharu',1],['yuran_tahunan','Yuran Tahunan','Yuran',12000,'*','*',1],['peperiksaan','Peperiksaan','Yuran',1500,'*','*',1],['kokurikulum','Kokurikulum','Yuran',1000,'*','*',1],['rekod_pencapaian','Rekod Pencapaian','Yuran',400,'*','*',1],['fail','Fail Peribadi','Yuran',500,'1,2,3,4A,4B,5A,5B','*',1],['fail6','Fail Peribadi','Yuran',1000,'6','*',1],['tag_nama','Tag Nama (3 keping)','Yuran',500,'*','*',1],['lencana','Lencana','Yuran',100,'*','*',1],['khatam','Khatam','Yuran',2000,'6','*',1],['srai','Peperiksaan SRAI','Yuran',1000,'6','*',1],['tuisyen','Pendaftaran Tuisyen','Yuran',1000,'5A,5B,6','*',1],
   ['iqra',"Iqra'",'Buku',1200,'1,2,3','*',1],['buku_latihan','Buku Latihan (4 percuma)','Buku',0,'*','*',4],['buku_latihan_tambahan','Buku Latihan Tambahan','Buku',100,'*','*',0],['buku_kerja','Buku Kerja (1 set)','Buku',3700,'*','*',1],['buku_teks','Buku Teks','Buku',0,'*','*',1],['amali_solat','Amali Solat','Buku',350,'5A,5B','*',1],['pchi','PCHI','Buku',350,'5A,5B','*',1],['hafazan','Hafazan','Buku',200,'5A,5B','*',1]
  ];
  const insert = db.prepare('INSERT INTO fee_items(code,label,category,price_cents,classes,types,default_quantity) VALUES(?,?,?,?,?,?,?)');
  db.transaction(() => items.forEach(item => insert.run(...item)))();
 }
}
migrate();
function audit(userId, action, detail='') { db.prepare('INSERT INTO audit_log(user_id,action,detail) VALUES(?,?,?)').run(userId || null, action, detail); }
function userFor(req) {
 const cookie = (req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith('sid='));
 const id = cookie && sessions.get(decodeURIComponent(cookie.slice(4)));
 return id ? db.prepare('SELECT * FROM users WHERE id=? AND aktif=1').get(id) : null;
}
function auth(req,res,next) { const user=userFor(req); if(!user)return res.status(401).json({error:'Sila log masuk'}); req.user=user; next(); }
function roles(...allowed) { return (req,res,next)=>auth(req,res,()=>allowed.includes(req.user.role)?next():res.status(403).json({error:'Akses tidak dibenarkan'})); }
function accessStudent(user, student) {
 if (user.role !== 'guru') return true;
 return !!db.prepare('SELECT 1 FROM user_classes WHERE user_id=? AND kelas=?').get(user.id,student.kelas);
}
function classAllowed(item, student) { return item.classes==='*' || item.classes.split(',').includes(shortClass(student.kelas)) || item.classes.split(',').includes(student.kelas); }
function eligible(item, student) { return !item.deleted && classAllowed(item,student) && (item.types==='*' || item.types.split(',').includes(student.jenis)); }
function createStudentItems(student) {
 const insert=db.prepare('INSERT INTO student_items(student_id,fee_item_id,label,category,unit_price_cents,quantity,wanted) VALUES(?,?,?,?,?,?,1)');
 for (const item of db.prepare('SELECT * FROM fee_items WHERE deleted=0').all().filter(i=>eligible(i,student))) {
  let price=item.price_cents;
  if(item.code==='buku_teks') { const rate=db.prepare('SELECT nilai FROM settings WHERE kunci=?').get('teks_'+shortClass(student.kelas)); price=rate?money(rate.nilai):0; }
  insert.run(student.id,item.id,item.label,item.category,price,item.default_quantity);
 }
}
function totals(studentId) {
 const due=db.prepare('SELECT COALESCE(SUM(CASE WHEN wanted=1 THEN unit_price_cents*quantity ELSE 0 END),0) n FROM student_items WHERE student_id=?').get(studentId).n;
 const paid=db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM payments WHERE student_id=? AND status='aktif'").get(studentId).n;
 const balance=Math.max(0,due-paid);
 return {total_cents:due,payed_cents:paid,baki_cents:balance,status:due===0||balance===0?'Selesai':paid===0?'Belum Bayar':'Bayaran Sebahagian'};
}
function studentListFor(user) { let rows=db.prepare('SELECT * FROM students ORDER BY nama').all(); if(user.role==='guru'){const allowed=db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(user.id).map(x=>x.kelas);rows=rows.filter(s=>allowed.includes(s.kelas));}return rows; }

app.post('/api/login',(req,res)=>{const {username,password}=req.body||{};const user=db.prepare('SELECT * FROM users WHERE username=? AND aktif=1').get(username);if(!user||!bcrypt.compareSync(password||'',user.password_hash))return res.status(401).json({error:'Nama pengguna atau kata laluan tidak sah'});const sid=crypto.randomBytes(32).toString('hex');sessions.set(sid,user.id);res.setHeader('Set-Cookie',`sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`);res.json({id:user.id,nama:user.nama,role:user.role});});
app.post('/api/logout',auth,(req,res)=>{const c=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('sid='));if(c)sessions.delete(decodeURIComponent(c.slice(4)));res.setHeader('Set-Cookie','sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');res.json({ok:true});});
app.get('/api/me',auth,(req,res)=>res.json({id:req.user.id,nama:req.user.nama,role:req.user.role,classes:req.user.role==='guru'?db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(req.user.id).map(x=>x.kelas):classes}));
app.get('/api/dashboard',auth,(req,res)=>{const students=studentListFor(req.user);let paid=0,due=0,done=0,unfinished=0;for(const student of students){const t=totals(student.id);paid+=t.payed_cents;due+=t.baki_cents;if(t.status==='Selesai')done++;else unfinished++;}res.json({murid:students.length,kutipan_cents:paid,tunggakan_cents:due,siap:done,belum:unfinished});});
app.get('/api/students',auth,(req,res)=>res.json(studentListFor(req.user).map(s=>({...s,...totals(s.id)}))));
app.post('/api/students',auth,(req,res)=>{const {nama,ic,kelas,jenis,tahun}=req.body||{};if(!nama||!ic||!kelas||!jenis||!tahun||!classes.includes(kelas)||!['Baharu','Sedia Ada'].includes(jenis))return res.status(400).json({error:'Semak maklumat murid'});if(req.user.role==='guru'&&!accessStudent(req.user,{kelas}))return res.status(403).json({error:'Anda tidak ditugaskan untuk kelas ini'});try{const id=db.transaction(()=>{const row=db.prepare('INSERT INTO students(nama,ic,kelas,jenis,tahun) VALUES(?,?,?,?,?)').run(nama.trim(),ic.trim(),kelas,jenis,String(tahun));const student=db.prepare('SELECT * FROM students WHERE id=?').get(row.lastInsertRowid);createStudentItems(student);audit(req.user.id,'DAFTAR_MURID',`${nama} | ${kelas} | ${tahun}`);return row.lastInsertRowid;})();res.status(201).json({id,...totals(id)});}catch(e){if(String(e.message).includes('UNIQUE'))return res.status(409).json({error:'Murid ini sudah didaftarkan untuk tahun akademik ini'});throw e;}});
app.get('/api/students/:id',auth,(req,res)=>{const student=db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);if(!student)return res.status(404).json({error:'Murid tidak ditemui'});if(!accessStudent(req.user,student))return res.status(403).json({error:'Akses tidak dibenarkan'});res.json({student,items:db.prepare('SELECT * FROM student_items WHERE student_id=? ORDER BY category,label').all(student.id),totals:totals(student.id),payments:db.prepare('SELECT p.*,u.nama petugas FROM payments p LEFT JOIN users u ON u.id=p.recorded_by WHERE p.student_id=? ORDER BY p.id DESC').all(student.id)});});
app.put('/api/students/:id/items',auth,(req,res)=>{const student=db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);if(!student)return res.status(404).json({error:'Murid tidak ditemui'});if(!accessStudent(req.user,student))return res.status(403).json({error:'Akses tidak dibenarkan'});if(db.prepare("SELECT 1 FROM payments WHERE student_id=? AND status='aktif' LIMIT 1").get(student.id))return res.status(400).json({error:'Kuantiti dikunci selepas bayaran direkodkan'});const update=db.prepare('UPDATE student_items SET wanted=?,quantity=? WHERE id=? AND student_id=?');db.transaction(()=>{for(const item of (req.body.items||[])){const quantity=Number(item.quantity);if(!Number.isInteger(quantity)||quantity<0||quantity>999)return;update.run(item.wanted?1:0,quantity,item.id,student.id);}audit(req.user.id,'UBAH_ITEM',`Akaun murid ${student.id}`);})();res.json(totals(student.id));});
app.get('/api/rates',auth,(req,res)=>{const items=db.prepare('SELECT * FROM fee_items WHERE deleted=0 ORDER BY category,label').all();const texts=Object.fromEntries(classes.map(c=>{const r=db.prepare('SELECT nilai FROM settings WHERE kunci=?').get('teks_'+shortClass(c));return[c,r?money(r.nilai):0];}));res.json({items,teks:texts,classes});});
app.put('/api/rates/:id',roles('pentadbir'),(req,res)=>{const b=req.body||{};if(!b.label||!['Yuran','Buku'].includes(b.category))return res.status(400).json({error:'Label dan kategori diperlukan'});const result=db.prepare('UPDATE fee_items SET label=?,category=?,price_cents=?,classes=?,types=?,default_quantity=?,deleted=? WHERE id=?').run(b.label.trim(),b.category,money(b.price_cents),b.classes||'*',b.types||'*',Math.max(0,Math.floor(Number(b.default_quantity)||0),0),b.deleted?1:0,req.params.id);if(!result.changes)return res.status(404).json({error:'Item tidak ditemui'});audit(req.user.id,b.deleted?'PADAM_KADAR':'UBAH_KADAR',b.label);res.json({ok:true});});
app.post('/api/rates',roles('pentadbir'),(req,res)=>{const b=req.body||{};if(!b.label||!['Yuran','Buku'].includes(b.category))return res.status(400).json({error:'Label dan kategori diperlukan'});const row=db.prepare('INSERT INTO fee_items(code,label,category,price_cents,classes,types,default_quantity) VALUES(?,?,?,?,?,?,?)').run(`custom_${crypto.randomUUID()}`,b.label.trim(),b.category,money(b.price_cents),b.classes||'*',b.types||'*',Math.max(0,Math.floor(Number(b.default_quantity)||0)));audit(req.user.id,'TAMBAH_ITEM',b.label);res.status(201).json({id:row.lastInsertRowid});});
app.put('/api/rates/text-book',roles('pentadbir'),(req,res)=>{const put=db.prepare('INSERT INTO settings(kunci,nilai) VALUES(?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai');db.transaction(()=>{for(const [kelas,cents] of Object.entries(req.body||{})){if(classes.includes(kelas))put.run('teks_'+shortClass(kelas),String(money(cents)));}})();audit(req.user.id,'UBAH_HARGA_BUKU_TEKS','Harga buku teks mengikut kelas');res.json({ok:true});});
app.post('/api/payments',auth,(req,res)=>{const {student_id,date,method,catatan}=req.body||{};const student=db.prepare('SELECT * FROM students WHERE id=?').get(student_id);if(!student)return res.status(404).json({error:'Murid tidak ditemui'});if(!accessStudent(req.user,student))return res.status(403).json({error:'Akses tidak dibenarkan'});if(req.user.role==='guru'&&!req.user.boleh_rekod)return res.status(403).json({error:'Guru belum dibenarkan merekod bayaran'});const amount=money(req.body.amount_cents);if(!amount||amount>totals(student.id).baki_cents)return res.status(400).json({error:'Jumlah bayaran tidak sah atau melebihi baki'});const receipt='RK-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+crypto.randomBytes(4).toString('hex').toUpperCase();const id=db.transaction(()=>{const r=db.prepare('INSERT INTO payments(student_id,amount_cents,date,method,catatan,receipt_no,recorded_by) VALUES(?,?,?,?,?,?,?)').run(student.id,amount,date||new Date().toISOString().slice(0,10),method||'Tunai',catatan||'',receipt,req.user.id);audit(req.user.id,'REKOD_BAYARAN',`${student.nama} ${receipt}`);return r.lastInsertRowid;})();res.status(201).json({payment_id:id,receipt_no:receipt,totals:totals(student.id)});});
app.get('/api/receipts/:id',auth,(req,res)=>{const payment=db.prepare('SELECT p.*,s.nama,s.kelas,s.tahun,u.nama petugas FROM payments p JOIN students s ON s.id=p.student_id LEFT JOIN users u ON u.id=p.recorded_by WHERE p.id=?').get(req.params.id);if(!payment)return res.status(404).json({error:'Resit tidak ditemui'});if(!accessStudent(req.user,{kelas:payment.kelas}))return res.status(403).json({error:'Akses tidak dibenarkan'});res.json({...payment,totals:totals(payment.student_id)});});
app.post('/api/payments/:id/cancel',roles('pentadbir'),(req,res)=>{if(!req.body.reason)return res.status(400).json({error:'Sebab pembatalan diperlukan'});const p=db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.id);if(!p||p.status!=='aktif')return res.status(404).json({error:'Transaksi aktif tidak ditemui'});db.prepare("UPDATE payments SET status='dibatalkan',cancel_reason=?,cancel_date=? WHERE id=?").run(req.body.reason,new Date().toISOString().slice(0,10),p.id);audit(req.user.id,'BATAL_BAYARAN',`${p.receipt_no}: ${req.body.reason}`);res.json({ok:true});});
app.get('/api/reports',auth,(req,res)=>{const q=req.query;let rows=studentListFor(req.user).filter(s=>(!q.tahun||s.tahun===q.tahun)&&(!q.kelas||s.kelas===q.kelas)&&(!q.nama||s.nama.toLowerCase().includes(q.nama.toLowerCase()))).map(s=>({...s,...totals(s.id)})).filter(s=>!q.status||s.status===q.status);if(q.jenis){rows=rows.filter(s=>db.prepare('SELECT 1 FROM student_items WHERE student_id=? AND category=? LIMIT 1').get(s.id,q.jenis));}if(q.dari||q.hingga){rows=rows.filter(s=>!!db.prepare("SELECT 1 FROM payments WHERE student_id=? AND status='aktif' AND (?='' OR date>=?) AND (?='' OR date<=?) LIMIT 1").get(s.id,q.dari||'',q.dari||'',q.hingga||'',q.hingga||''));}res.json(rows);});
app.get('/api/users',roles('pentadbir'),(req,res)=>res.json(db.prepare('SELECT id,nama,username,role,boleh_rekod,aktif FROM users').all().map(u=>({...u,classes:db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(u.id).map(x=>x.kelas)}))));
app.post('/api/users',roles('pentadbir'),(req,res)=>{const b=req.body||{};if(!b.nama||!b.username||!b.password||!['pentadbir','bendahari','guru'].includes(b.role))return res.status(400).json({error:'Maklumat pengguna tidak lengkap'});try{const id=db.transaction(()=>{const r=db.prepare('INSERT INTO users(nama,username,password_hash,role,boleh_rekod) VALUES(?,?,?,?,?)').run(b.nama,b.username,bcrypt.hashSync(b.password,10),b.role,b.role==='guru'&&b.boleh_rekod?1:0);for(const kelas of (b.classes||[]))if(classes.includes(kelas))db.prepare('INSERT OR IGNORE INTO user_classes(user_id,kelas) VALUES(?,?)').run(r.lastInsertRowid,kelas);audit(req.user.id,'TAMBAH_PENGGUNA',b.username);return r.lastInsertRowid;})();res.status(201).json({id});}catch(e){res.status(409).json({error:'Nama pengguna sudah digunakan'});}});
app.get('/api/backup',roles('pentadbir'),(req,res)=>{const file=path.join(__dirname,`sandaran-${Date.now()}.db`);db.backup(file).then(()=>res.download(file, path.basename(file),()=>{try{fs.unlinkSync(file);}catch{}})).catch(()=>res.status(500).json({error:'Sandaran gagal'}));});
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`Sistem KAFA berjalan di http://localhost:${PORT}`));
