require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const path = require("path");
const pool = require("./db");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const JWT_SECRET = process.env.JWT_SECRET || "development_only_change_me";

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Please log in." });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: "Session expired. Please log in again." }); }
}
const allow = (...roles) => (req,res,next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({error:"You do not have permission."});

function calculatePremium(coverage, rate, years, type) {
  const factor = type === "life" ? 1 : type === "vehicle" ? 1.08 : 1.15;
  return Math.round((Number(coverage) * Number(rate) * factor * (1 + Math.max(0, years - 1) * 0.015)) * 100) / 100;
}
async function logError(res, err) {
  console.error(err);
  return res.status(500).json({error:"Server error. Check the terminal for details."});
}

app.post("/api/auth/register", async (req,res) => {
  try {
    const {full_name,email,password,phone} = req.body;
    if (!full_name || !email || !password || password.length < 8)
      return res.status(400).json({error:"Name, valid email and password (minimum 8 characters) are required."});
    const hash = await bcrypt.hash(password, 10);
    const [result] = await pool.execute(
      "INSERT INTO users(full_name,email,password_hash,phone,role) VALUES(?,?,?,?, 'policyholder')",
      [full_name.trim(),email.toLowerCase().trim(),hash,phone || null]);
    const token = jwt.sign({id:result.insertId,role:"policyholder",name:full_name},JWT_SECRET,{expiresIn:"8h"});
    res.status(201).json({token,user:{id:result.insertId,full_name,role:"policyholder"}});
  } catch(e) { if(e.code==="ER_DUP_ENTRY") return res.status(409).json({error:"Email already registered."}); return logError(res,e); }
});

app.post("/api/auth/login", async (req,res) => {
  try {
    const [rows] = await pool.execute("SELECT * FROM users WHERE email=?",[String(req.body.email||"").toLowerCase().trim()]);
    if (!rows.length || !(await bcrypt.compare(req.body.password||"",rows[0].password_hash)))
      return res.status(401).json({error:"Invalid email or password."});
    const u=rows[0], token=jwt.sign({id:u.id,role:u.role,name:u.full_name},JWT_SECRET,{expiresIn:"8h"});
    res.json({token,user:{id:u.id,full_name:u.full_name,role:u.role}});
  } catch(e){return logError(res,e);}
});

app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));

app.get("/api/policies",auth,async(req,res)=>{
  try { const [rows]=await pool.execute("SELECT * FROM policies WHERE active=1 ORDER BY type,coverage_amount"); res.json(rows); }
  catch(e){return logError(res,e);}
});
app.post("/api/premium/quote",auth,async(req,res)=>{
  try {
    const {policy_id,coverage,tenure_years}=req.body;
    const [rows]=await pool.execute("SELECT * FROM policies WHERE id=? AND active=1",[policy_id]);
    if(!rows.length) return res.status(404).json({error:"Policy not found."});
    const p=rows[0], c=Number(coverage), y=Number(tenure_years);
    if(!Number.isFinite(c)||c<=0||c>Number(p.coverage_amount)||!Number.isInteger(y)||y<p.min_tenure||y>p.max_tenure)
      return res.status(400).json({error:`Coverage must be between 1 and ${p.coverage_amount}; tenure must be ${p.min_tenure}-${p.max_tenure} years.`});
    res.json({annual_premium:calculatePremium(c,p.base_rate,y,p.type),coverage:c,tenure_years:y,disclaimer:"Illustrative estimate only; not an actual insurance quotation."});
  } catch(e){return logError(res,e);}
});

app.post("/api/subscriptions",auth,allow("policyholder","agent","admin"),async(req,res)=>{
  const conn=await pool.getConnection();
  try {
    const {policy_id,coverage,tenure_years,customer_id}=req.body;
    const ownerId=req.user.role==="policyholder"?req.user.id:Number(customer_id);
    if(!ownerId) return res.status(400).json({error:"Customer ID is required for agent/admin enrollment."});
    const [pRows]=await conn.execute("SELECT * FROM policies WHERE id=? AND active=1",[policy_id]);
    if(!pRows.length) return res.status(404).json({error:"Policy not found."});
    const p=pRows[0], c=Number(coverage), y=Number(tenure_years);
    if(!Number.isFinite(c)||c<=0||c>Number(p.coverage_amount)||!Number.isInteger(y)||y<p.min_tenure||y>p.max_tenure)
      return res.status(400).json({error:"Coverage or tenure is outside the permitted range."});
    const premium=calculatePremium(c,p.base_rate,y,p.type);
    const [result]=await conn.execute(
      "INSERT INTO subscriptions(user_id,policy_id,agent_id,sum_insured,tenure_years,annual_premium) VALUES(?,?,?,?,?,?)",
      [ownerId,p.id,req.user.role==="agent"?req.user.id:null,c,y,premium]);
    res.status(201).json({message:"Enrollment created. Complete simulated payment to activate it.",subscription_id:result.insertId,annual_premium:premium});
  } catch(e){return logError(res,e);} finally{conn.release();}
});

app.post("/api/payments/simulate",auth,async(req,res)=>{
  const conn=await pool.getConnection();
  try {
    const id=Number(req.body.subscription_id);
    await conn.beginTransaction();
    const [rows]=await conn.execute("SELECT * FROM subscriptions WHERE id=? FOR UPDATE",[id]);
    if(!rows.length){await conn.rollback();return res.status(404).json({error:"Subscription not found."});}
    const s=rows[0];
    if(s.user_id!==req.user.id && !["admin","agent"].includes(req.user.role)){await conn.rollback();return res.status(403).json({error:"Not your subscription."});}
    if(s.status!=="pending_payment"){await conn.rollback();return res.status(400).json({error:"This subscription is not awaiting payment."});}
    const ref="SIM-"+crypto.randomBytes(5).toString("hex").toUpperCase();
    const [pay]=await conn.execute("INSERT INTO payments(subscription_id,user_id,amount,payment_ref,method,status) VALUES(?,?,?,?, 'SIMULATED','success')",
      [s.id,s.user_id,s.annual_premium,ref]);
    const today=new Date();
    const startDate=today.toISOString().slice(0,10);
    const end=new Date(today);
    end.setFullYear(end.getFullYear()+Number(s.tenure_years));
    const endDate=end.toISOString().slice(0,10);
    await conn.execute("UPDATE subscriptions SET status='active',start_date=?,end_date=? WHERE id=?",[startDate,endDate,s.id]);
    await conn.commit();
    res.status(201).json({message:"Simulated payment successful.",receipt:{payment_id:pay.insertId,reference:ref,amount:s.annual_premium,status:"SUCCESS",note:"Fictional academic receipt. No money was collected."}});
  } catch(e){await conn.rollback();return logError(res,e);} finally{conn.release();}
});

app.get("/api/subscriptions",auth,async(req,res)=>{
  try {
    let sql=`SELECT s.*,p.name AS policy_name,p.type,u.full_name AS customer_name
      FROM subscriptions s JOIN policies p ON p.id=s.policy_id JOIN users u ON u.id=s.user_id`;
    let args=[];
    if(req.user.role==="policyholder"){sql+=" WHERE s.user_id=?";args.push(req.user.id);}
    else if(req.user.role==="agent"){sql+=" WHERE s.agent_id=?";args.push(req.user.id);}
    sql+=" ORDER BY s.created_at DESC";
    const [rows]=await pool.execute(sql,args);res.json(rows);
  }catch(e){return logError(res,e);}
});
app.get("/api/renewals",auth,async(req,res)=>{
  try{
    const today=new Date().toISOString().slice(0,10);
    const in30Days=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
    let sql=`SELECT s.id,s.end_date,s.annual_premium,p.name AS policy_name,u.full_name AS customer_name
      FROM subscriptions s JOIN policies p ON p.id=s.policy_id JOIN users u ON u.id=s.user_id
      WHERE s.status='active' AND s.end_date BETWEEN ? AND ?`;
    let args=[today,in30Days];
    if(req.user.role==="policyholder"){sql+=" AND s.user_id=?";args.push(req.user.id);}
    else if(req.user.role==="agent"){sql+=" AND s.agent_id=?";args.push(req.user.id);}
    sql+=" ORDER BY s.end_date ASC";
    const [rows]=await pool.execute(sql,args);res.json(rows);
  }catch(e){return logError(res,e);}
});

app.get("/api/payments",auth,async(req,res)=>{
  try {
    let sql="SELECT p.*,s.policy_id,pl.name AS policy_name FROM payments p JOIN subscriptions s ON s.id=p.subscription_id JOIN policies pl ON pl.id=s.policy_id";
    let args=[];
    if(req.user.role==="policyholder"){sql+=" WHERE p.user_id=?";args.push(req.user.id);}
    sql+=" ORDER BY p.paid_at DESC";const [rows]=await pool.execute(sql,args);res.json(rows);
  }catch(e){return logError(res,e);}
});

app.post("/api/claims",auth,allow("policyholder"),async(req,res)=>{
  try {
    const {subscription_id,claim_amount,reason,incident_date}=req.body;
    const amount=Number(claim_amount);
    const [rows]=await pool.execute("SELECT * FROM subscriptions WHERE id=? AND user_id=?",[subscription_id,req.user.id]);
    if(!rows.length)return res.status(404).json({error:"Subscription not found."});
    const s=rows[0];
    if(s.status!=="active")return res.status(400).json({error:"Claims require an active policy."});
    if(!Number.isFinite(amount)||amount<=0||amount>Number(s.sum_insured))return res.status(400).json({error:"Claim amount must be greater than zero and not exceed sum insured."});
    if(!reason||!incident_date||new Date(incident_date)>new Date())return res.status(400).json({error:"Provide a reason and a valid incident date not in the future."});
    if(new Date(incident_date)<new Date(s.start_date))return res.status(400).json({error:"Incident date cannot be before policy start date."});
    const [result]=await pool.execute("INSERT INTO claims(subscription_id,user_id,claim_amount,reason,incident_date) VALUES(?,?,?,?,?)",
      [s.id,req.user.id,amount,reason.trim(),incident_date]);
    res.status(201).json({message:"Claim submitted for review.",claim_id:result.insertId});
  }catch(e){return logError(res,e);}
});
app.get("/api/claims",auth,async(req,res)=>{
  try{
    let sql=`SELECT c.*,u.full_name AS customer_name,p.name AS policy_name FROM claims c
      JOIN users u ON u.id=c.user_id JOIN subscriptions s ON s.id=c.subscription_id JOIN policies p ON p.id=s.policy_id`;
    let args=[];if(req.user.role==="policyholder"){sql+=" WHERE c.user_id=?";args.push(req.user.id);}
    sql+=" ORDER BY c.created_at DESC";const [rows]=await pool.execute(sql,args);res.json(rows);
  }catch(e){return logError(res,e);}
});
app.patch("/api/claims/:id/status",auth,allow("agent","admin"),async(req,res)=>{
  try{
    const {status,review_note}=req.body;
    const allowed=["under_review","approved","rejected","paid"];
    if(!allowed.includes(status))return res.status(400).json({error:"Invalid claim workflow status."});
    const [rows]=await pool.execute("SELECT * FROM claims WHERE id=?",[req.params.id]);
    if(!rows.length)return res.status(404).json({error:"Claim not found."});
    const current=rows[0].status;
    const transitions={submitted:["under_review","rejected"],under_review:["approved","rejected"],approved:["paid"],rejected:[],paid:[]};
    if(!transitions[current].includes(status))return res.status(400).json({error:`Cannot move claim from ${current} to ${status}.`});
    await pool.execute("UPDATE claims SET status=?,reviewer_id=?,review_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [status,req.user.id,review_note||null,req.params.id]);
    res.json({message:"Claim status updated.",status});
  }catch(e){return logError(res,e);}
});

app.get("/api/admin/summary",auth,allow("admin"),async(req,res)=>{
  try{
    const [[u]]=await pool.query("SELECT COUNT(*) AS total_users FROM users");
    const [[s]]=await pool.query("SELECT COUNT(*) AS total_subscriptions FROM subscriptions");
    const [[c]]=await pool.query("SELECT COUNT(*) AS open_claims FROM claims WHERE status IN ('submitted','under_review')");
    const [[p]]=await pool.query("SELECT COALESCE(SUM(amount),0) AS simulated_premium_total FROM payments WHERE status='success'");
    res.json({...u,...s,...c,...p});
  }catch(e){return logError(res,e);}
});

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
const port=Number(process.env.PORT||3000);
app.listen(port,()=>console.log(`Insurance Management System running at http://localhost:${port} (db: ${pool.driver})`));
