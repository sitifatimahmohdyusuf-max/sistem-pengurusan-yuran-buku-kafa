const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'kafa.db');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

app.use(express.json({limit:'2mb'}));
app.use(express.static(path.join(__dirname, 'public')));

const db = new Database(DB_FILE);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

function migrate(){
 db.exec(`
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT NOT NULL, username TEXT NOT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('pentadbir','bendahari','guru')), boleh_rekod INTEGER NOT NULL DEFAULT 1, aktif INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS user_classes(user_id INTEGER NOT NULL, kelas TEXT NOT NULL, PRIMARY KEY(user_id,kelas), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS settings(kunci TEXT PRIMARY KEY, nilai TEXT);
 CREATE TABLE IF NOT EXISTS students(id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT NOT NULL, ic TEXT NOT NULL, kelas TEXT NOT NULL, jenis TEXT NOT NULL CHECK(jenis IN ('Baharu','Sedia Ada')), tahun TEXT NOT NULL, UNIQUE(ic,tahun));
 CREATE TABLE IF NOT EXISTS fee_items(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, label TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('Yuran','Buku')), price_cents INTEGER NOT NULL DEFAULT 0, classes TEXT NOT NULL DEFAULT '*', types TEXT NOT NULL DEFAULT '*', default_quantity INTEGER NOT NULL DEFAULT 1, editable INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS student_items(id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER NOT NULL, fee_item_id INTEGER NOT NULL, label TEXT NOT NULL, category TEXT NOT NOT NULL CHECK(category IN ('Yuran','Buku')), unit_price_cents INTEGER NOT NULL, quantity INTEGER NOT NOT NULL DEFAULT 1, wanted INTEGER NOT NOT NULL DEFAULT 1, FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER NOT NULL, amount_cents INTEGER NOT NULL, date TEXT NOT NULL, method TEXT NOT NULL, catatan TEXT, receipt_no TEXT UNIQUE NOT NULL, recorded_by INTEGER, status TEXT NOT NULL DEFAULT 'aktif', cancel_reason TEXT, cancel_date TEXT, FOREIGN KEY(student_id) REFERENCES students(id), FOREIGN KEY(recorded_by) REFERENCES users(id));
 CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS idx_students_year ON students(tahun);
 CREATE INDEX IF NOT EXISTS idx_students_class ON students(kelas);
 CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
 `);

 // Compatible migrations for databases created from an older release
 const sc = db.prepare("PRAGMA table_info(student_items)").all();
 if(sc.length && !sc.some(c=>c.name==='wanted')) db.exec("ALTER TABLE student_items ADD COLUMN wanted INTEGER NOT NULL DEFAULT 1");

 const admin = db.prepare('SELECT id FROM users WHERE role=? LIMIT 1').get('pentadbir');
 if(!admin){
  const password = process.env.ADMIN_PASSWORD || 'TukarSega11';
  db.prepare('INSERT INTO users(nama,username,password_hash,role,aktif) VALUES(?,?,?,?,1)').run('Pentadbir','admin',bcrypt.hashSync(password,10),'pentadbir');
 }

 const count = db.prepare('SELECT COUNT(*) n FROM fee_items').get().n;
 if(count===0){
  const ins = db.prepare("INSERT INTO fee_items(code,label,category,price_cents,classes,types,default_quantity,editable) VALUES(?,?,?,?,?,?,?,1)");
  const defaults = [
   ['pendaftaran','Pendaftaran','Yuran',1000,'*','Baharu',1],['yuran_tahunan','Yuran Tahunan','Yuran',12000,'*','*',1],['peperiksaan','Peperiksaan','Yuran',1500,'*','*',1],['kokurikulum','Kokurikulum','Yuran',1000,'*','*',1],['rekod_pencapaian','Rekod Pencapaian','Yuran',400,'*','*',1],['fail','Fail Peribadi','Yuran',500,'1,2,3,4A,4B,5A,5B','*',1],['fail6','Fail Peribadi','Yuran',1000,'6','*',1],['tag_nama','Tag Nama (3 keping)','Yuran',500,'*','*',1],['lencana','Lencana','Yuran',100,'*','*',1],['khatam','Khatam','Yuran',2000,'6','*',1],['srai','Peperiksaan SRAI','Yuran',1000,'6','*',1],['tuisyen','Pendaftaran Tuisyen','Yuran',1000,'5A,5B,6','*',1],
   ['iqra','Iqra\'','Buku',1200,'1,2,3','*',1],['buku_latihan','Buku Latihan','Buku',0,'*','*',4],['buku_latihan_tambahan','Buku Latihan Tambahan','Buku',100,'*','*',0],['buku_kerja','Buku Kerja','Buku',3700,'*','*',1],['buku_teks','Buku Teks','Buku',0,'*','*',1],['amali_solat','Amali Solat','Buku',350,'5A,5B','*',1],['pchi','PCHI','Buku',350,'5A,5B','*',1],['hafazan','Hafazan','Buku',200,'5A,5B','*',1]
  ];
  const tx=db.transaction(()=>defaults.forEach(x=>ins.run(...x))); tx();
 }
}
migrate();

const classes=['Tahun 1','Tahun 2','Tahun 3','Tahun 4A','Tahun 4B','Tahun 5A','Tahun 5B','Tahun 6'];
function shortClass(k){return k.replace('Tahun ','');}

// HMAC cookie session (no external session store)
const sessions=new Map();
function sessionUser(req){
 const c=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='));
 if(!c) return null;
 const sid=decodeURIComponent(c.slice(4));
 const uid=sessions.get(sid); if(!uid) return null;
 return db.prepare('SELECT * FROM users WHERE id=? AND aktif=1').get(uid);
}
function requireAuth(req,res,next){const u=sessionUser(req);if(!u)return res.status(401).json({error:'Sila log masuk'});req.user=u;next();}
function requireRole(...roles){return (req,res,next)=>requireAuth(req,res,()=>{if(!roles.includes(req.user.role))return res.status(403).json({error:'Akses tidak dibenarkan'});next();});}
function audit(userId,action,detail){db.prepare('INSERT INTO audit_log(user_id,action,detail) VALUES(?,?,?)').run(userId||null,action,detail||'');}
function canAccessStudent(u,s){if(u.role==='pentadbir'||u.role==='bendahari')return true;if(u.role==='guru'){const r=db.prepare('SELECT 1 FROM user_classes WHERE user_id=? AND kelas=?').get(u.id,s.kelas);return !!r;}return false;}
function matches(item,student){
 if(item.deleted) return false;
 const short=shortClass(student.kelas);
 const cs=item.classes==='*' ? true : item.classes.split(',').includes(short) || item.classes.split(',').includes(student.kelas);
 const ts=item.types==='*' || item.types.split(',').includes(student.jenis);
 return cs&&ts;
}
function createStudentItems(student){
 const items=db.prepare('SELECT * FROM fee_items WHERE deleted=0').all().filter(i=>matches(i,student));
 const ins=db.prepare('INSERT OR IGNORE INTO student_items(student_id,fee_item_id,label,category,unit_price_cents,quantity,wanted) VALUES(?,?,?,?,?,?,1)');
 for(const i of items){
  let price=i.price_cents;
  if(i.code==='buku_teks'){
   const s=db.prepare('SELECT nilai FROM settings WHERE kunci=?').get('teks_'+shortClass(student.kelas));
   price=s?Number(s.nilai):0;
  }
  ins.run(student.id,i.id,i.label,i.category,price,i.default_quantity);
 }
}
function totals(studentId){
 const row=db.prepare("SELECT COALESCE(SUM(CASE WHEN wanted=1 THEN unit_price_cents*quantity ELSE 0 END),0) total FROM student_items WHERE student_id=?").get(studentId);
 const pay=db.prepare("SELECT COALESCE(SUM(amount_cents),0) total FROM payments WHERE student_id=? AND status='aktif'").get(studentId);
 const total=row.total,payed=pay.total,baki=Math.max(0,total-payed);
 const status=total===0?'Selesai':payed===0?'Belum Bayar':baki===0?'Selesai':'Bayaran Sebahagian';
 return {total_cents:total,payed_cents:payed,baki_cents:baki,status};
}

app.post('/api/login',(req,res)=>{
 const {username,password}=req.body||{};
 const u=db.prepare('SELECT * FROM users WHERE username=? AND aktif=1').get(username);
 if(!u||!bcrypt.compareSync(password||'',u.password_hash))return res.status(401).json({error:'Nama pengguna atau kata laluan tidak sah'});
 const sid=crypto.randomBytes(24).toString('hex'); sessions.set(sid,u.id);
 res.setHeader('Set-Cookie',`sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${7*24*3600}`);
 res.json({id:u.id,nama:u.nama,role:u.role});
});
app.post('/api/logout',requireAuth,(req,res)=>{const c=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='));if(c)sessions.delete(decodeURIComponent(c.slice(4)));res.json({ok:true});});
app.get('/api/me',requireAuth,(req,res)=>res.json({id:req.user.id,nama:req.user.nama,role:req.user.role,classes:req.user.role==='guru'?db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(req.user.id).map(x=>x.kelas):classes}));

app.get('/api/dashboard',requireRole('pentadbir','bendahari','guru'),(req,res)=>{
 let where='',params=[];
 if(req.user.role==='guru'){where=' WHERE s.kelas IN ('+req.user.id+')';const cs=db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(req.user.id).map(x=>x.kelas);if(!cs.length){where=' WHERE 1=0'}else{where=' WHERE s.kelas IN ('+cs.map(()=>'?').join(',')+')';params=cs;}}
 const students=db.prepare(`SELECT s.* FROM students s${where}`).all(...params);
 let kutipan=0,tunggakan=0,siap=0,belum=0;
 for(const s of students){const t=totals(s.id);kutipan+=t.payed_cents;tunggakan+=t.baki_cents;if(t.status==='Selesai')siap++;else belum++;}
 res.json({murid:students.length, kutipan_cents:kutipan,tunggakan_cents:tunggakan,siap,belum});
});

app.get('/api/students',requireAuth,(req,res)=>{
 let rows=db.prepare('SELECT * FROM students ORDER BY nama').all();
 if(req.user.role==='guru'){const cs=db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(req.user.id).map(x=>x.kelas);rows=rows.filter(s=>cs.includes(s.kelas));}
 res.json(rows.map(s=>({...s,...totals(s.id)})));
});
app.get('/api/students/:id',requireAuth,(req,res)=>{
 const s=db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);if(!s)return res.status(404).json({error:'Murid tidak ditemui'});if(!canAccessStudent(req.user,s))return res.status(403).json({error:'Akses tidak dibenarkan'});
 const items=db.prepare('SELECT * FROM student_items WHERE student_id=? ORDER BY category,label').all(s.id);
 res.json({student:s,items,totals:totals(s.id),payments:db.prepare('SELECT p.*,u.nama AS petugas FROM payments p LEFT JOIN users u ON u.id=p.recorded_by WHERE p.student_id=? ORDER BY p.date DESC,p.id DESC').all(s.id)});
});
app.post('/api/students',requireAuth,(req,res)=>{
 const {nama,ic,kelas,jenis,tahun}=req.body||{};
 if(!nama||!ic||!kelas||!jenis||!tahun)return res.status(400).json({error:'Lengkapkan semua medan'});
 if(!classes.includes(kelas))return res.status(400).json({error:'Kelas tidak sah'});
 if(req.user.role==='guru'){const ok=db.prepare('SELECT 1 FROM user_classes WHERE user_id=? AND kelas=?').get(req.user.id,kelas);if(!ok)return res.status(403).json({error:'Anda tidak ditugaskan untuk kelas ini'});}
 const dup=db.prepare('SELECT id FROM students WHERE ic=? AND tahun=?').get(ic,tahun);if(dup)return res.status(409).json({error:'Murid ini sudah didaftarkan untuk tahun akademik ini'});
 const tx=db.transaction(()=>{const r=db.prepare('INSERT INTO students(nama,ic,kelas,jenis,tahun) VALUES(?,?,?,?,?)').run(nama,ic,kelas,jenis,tahun);const s=db.prepare('SELECT * FROM students WHERE id=?').get(r.lastInsertRowid);createStudentItems(s);audit(req.user.id,'DAFTAR_MURID',`${nama} | ${kelas} | ${tahun}`);return s;});
 res.status(201).json(tx());
});
app.put('/api/students/:id/items',requireAuth,(req,res)=>{
 const s=db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);if(!s)return res.status(404).json({error:'Murid tidak ditemui'});if(!canAccessStudent(req.user,s))return res.status(403).json({error:'Akses tidak dibenarkan'});
 const paid=db.prepare("SELECT COUNT(*) n FROM payments WHERE student_id=? AND status='aktif'").get(s.id).n;if(paid) return res.status(400).json({error:'Rekod item dikunci selepas pembayaran direkodkan'});
 const tx=db.transaction(()=>{const upd=db.prepare('UPDATE student_items SET wanted=?,quantity=? WHERE id=? AND student_id=?');for(const x of req.body.items||[]){const q=Math.max(0,Number.parseInt(x.quantity)||0);upd.run(x.wanted?1:0,q,x.id,s.id);}audit(req.user.id,'UBAH_ITEM',`Murid ${s.id}: jumlah item dikemas kini`);});tx();res.json(totals(s.id));
});

app.get('/api/rates',requireRole('pentadbir','bendahari','guru'),(req,res)=>{
 const items=db.prepare('SELECT * FROM fee_items WHERE deleted=0 ORDER BY category,label').all();
 const teks=Object.fromEntries(classes.map(k=>{const short=shortClass(k);const r=db.prepare('SELECT nilai FROM settings WHERE kunci=?').get('teks_'+short);return [k,r?Number(r.nilai):0];}));
 res.json({items,teks,classes});
});
app.put('/api/rates/:id',requireRole('pentadbir'),(req,res)=>{
 const b=req.body||{};const r=db.prepare('UPDATE fee_items SET label=?,price_cents=?,classes=?,types=?,default_quantity=?,deleted=? WHERE id=?').run(b.label,Math.max(0,Math.round(Number(b.price_cents)||0)),b.classes||'*',b.types||'*',Math.max(0,Number.parseInt(b.default_quantity)||0,b.deleted?1:0),req.params.id);
 if(!r.changes)return res.status(404).json({error:'Item tidak ditemui'});audit(req.user.id,'UBAH_KADAR',`Item ${req.params.id}`);res.json({ok:true});
});
app.post('/api/rates',requireRole('pentadbir'),(req,res)=>{
 const b=req.body||{};if(!b.label||!['Yuran','Buku'].includes(b.category))return res.status(400).json({error:'Label dan kategori diperlukan'});
 try{const r=db.prepare('INSERT INTO fee_items(code,label,category,price_cents,classes,types,default_quantity,editable) VALUES(?,?,?,?,?,?,?,1)').run(`custom_${Date.now()}`,b.label,b.category,Math.max(0,Math.round(Number(b.price_cents)||0)),b.classes||'*',b.types||'*',Math.max(0,Number.parseInt(b.default_quantity)||0));audit(req.user.id,'TAMBAH_ITEM',b.label);res.status(201).json({id:r.lastInsertRowid});}catch(e){res.status(400).json({error:'Tidak dapat menambah item'});}
});
app.post('/api/rates/text-book',requireRole('pentadbir'),(req,res)=>{
 const tx=db.transaction(()=>{for(const [kelas,cents] of Object.entries(req.body||{})){const short=shortClass(kelas);db.prepare('INSERT INTO settings(kunci,nilai) VALUES(?,?) ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai').run('teks_'+short,String(Math.max(0,Math.round(Number(cents)||0))))}});tx();audit(req.user.id,'UBAH_HARGA_BUKU_TEKS','Tetapan mengikut kelas');res.json({ok:true});
});

app.post('/api/payments',requireAuth,(req,res)=>{
 const {student_id,amount_cents,date,method,catatan}=req.body||{};
 if(!['pentadbir','bendahari','guru'].includes(req.user.role))return res.status(403).json({error:'Akses tidak dibenarkan'});
 const s=db.prepare('SELECT * FROM students WHERE id=?').get(student_id);if(!s)return res.status(404).json({error:'Murid tidak ditemui'});if(!canAccessStudent(req.user,s))return res.status(403).json({error:'Akses tidak dibenarkan'});if(req.user.role==='guru'){const p=db.prepare('SELECT boleh_rekod FROM users WHERE id=?').get(req.user.id);if(!p.boleh_rekod)return res.status(403).json({error:'Rekod pembayaran belum dibenarkan untuk guru anda'});}
 const amount=Math.round(Number(amount_cents)||0);if(amount<=0)return res.status(400).json({error:'Jumlah bayaran mesti lebih daripada RM0'});
 const t=totals(s.id);if(amount>t.baki_cents)return res.status(400).json({error:'Bayaran melebihi baki'});
 const receiptNo='RK-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+crypto.randomBytes(3).toString('hex').toUpperMap?.()??'';
 const receiptNo2='RK-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+String(db.prepare('SELECT COUNT(*) n FROM payments').get().n+1).padStart(5,'0');
 const tx=db.transaction(()=>{const r=db.prepare('INSERT INTO payments(student_id,amount_cents,date,method,catatan,receipt_no,recorded_by) VALUES(?,?,?,?,?,?,?)').run(s.id,amount,date||new Date().toISOString().slice(0,10),method||'Tunai',catatan||'',receiptNo2,req.user.id);audit(req.user.id,'REKOD_BAYARAN',`${s.nama}: RM${(amount/100).toFixed(2)} | ${receiptNo2}`);return r.lastInsertRowid;});
 res.status(201).json({payment_id:tx(),receipt_no:receiptNo2,totals:totals(s.id)});
});

app.get('/api/reports',requireRole('pentadbir','bendahari','guru'),(req,res)=>{
 const q=req.query||{};let rows=db.prepare('SELECT * FROM students').all();
 if(req.user.role==='guru'){const cs=db.prepare('SELECT kelas FROM user_classes WHERE user_id=?').all(req.user.id).map(x=>x.kelas);rows=rows.filter(s=>cs.includes(s.kelas));}
 rows=rows.filter(s=>(!q.tahun||s.tahun===q.tahun)&&(!q.kelas||s.kelas===q.kelas)&&(!q.nama||s.nama.toLowerCase().includes(String(q.nama).toLowerCase())));
 rows=rows.map(s=>{const t=totals(s.id);return {...s,...t};}).filter(s=>!q.status||s.status===q.status);
 res.json(rows);
});

app.get('/api/backup',requireRole('pentadbir'),(req,res)=>{
 const file=path.join(__dirname,'backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.db');
 fs.copyFileSync(DB_FILE,file);res.download(file,file.split('/').pop(),()=>{try{fs.unlinkSync(file)}catch{}});
});

app.get('/api/users',requireRole('pentadbir'),(req,res)=>res.json(db.prepare('SELECT id,nama,username,role,boleh_rekod,aktif FROM users').all()));
app.post('/api/users',requireRole('pentadbir'),(req,res)=>{const b=req.body||{};if(!b.nama||!b.username||!b.password||!['pentadbir','bendahari','guru'].includes(b.role))return res.status(400).json({error:'Maklumat pengguna tidak lengkap'});try{const r=db.prepare('INSERT INTO users(nama,username,password_hash,role,boleh_rekod,aktif) VALUES(?,?,?,?,?,1)').run(b.nama,b.username,bcrypt.hashSync(b.password,10),b.role,b.role==='guru'&&b.boleh_rekod?1:1);const uid=r.lastInsertRowid;if(b.role==='guru'&&Array.isArray(b.classes)){const ins=db.prepare('INSERT OR IGNORE INTO user_classes(user_id,kelas) VALUES(?,?)');for(const k of b.classes)ins.run(uid,k);}audit(req.user.id,'TAMBAH_PENGGUNA',b.username);res.status(201).json({id:uid});}catch(e){res.status(409).json({error:'Nama pengguna sudah digunakan'});}});

app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.listen(PORT,()=>console.log(`Sistem KAFA berjalan di http://localhost:${PORT}`));
