CREATE DATABASE IF NOT EXISTS insurance_management;
USE insurance_management;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(20),
  role ENUM('policyholder','agent','admin') NOT NULL DEFAULT 'policyholder',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS policies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  policy_code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  type ENUM('health','vehicle','life') NOT NULL,
  description TEXT,
  coverage_amount DECIMAL(12,2) NOT NULL,
  base_rate DECIMAL(7,4) NOT NULL,
  min_tenure INT NOT NULL DEFAULT 1,
  max_tenure INT NOT NULL DEFAULT 30,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  policy_id INT NOT NULL,
  agent_id INT NULL,
  sum_insured DECIMAL(12,2) NOT NULL,
  tenure_years INT NOT NULL,
  annual_premium DECIMAL(10,2) NOT NULL,
  status ENUM('pending_payment','active','expired','cancelled') NOT NULL DEFAULT 'pending_payment',
  start_date DATE NULL,
  end_date DATE NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (policy_id) REFERENCES policies(id),
  FOREIGN KEY (agent_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  subscription_id INT NOT NULL,
  user_id INT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  payment_ref VARCHAR(50) NOT NULL UNIQUE,
  method VARCHAR(30) NOT NULL DEFAULT 'SIMULATED',
  status ENUM('success','failed') NOT NULL,
  paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS claims (
  id INT AUTO_INCREMENT PRIMARY KEY,
  subscription_id INT NOT NULL,
  user_id INT NOT NULL,
  claim_amount DECIMAL(10,2) NOT NULL,
  reason TEXT NOT NULL,
  incident_date DATE NOT NULL,
  status ENUM('submitted','under_review','approved','rejected','paid') NOT NULL DEFAULT 'submitted',
  reviewer_id INT NULL,
  review_note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (reviewer_id) REFERENCES users(id)
);

INSERT IGNORE INTO policies
(policy_code,name,type,description,coverage_amount,base_rate,min_tenure,max_tenure) VALUES
('HLT-001','Care Basic','health','Basic hospitalisation cover for demonstration.',500000,0.045,1,5),
('HLT-002','Care Plus','health','Higher health cover with a longer tenure option.',1000000,0.038,1,5),
('VEH-001','Motor Secure','vehicle','Vehicle protection plan for educational simulation.',800000,0.032,1,3),
('LIF-001','Life Protect','life','Term life cover for demonstration purposes.',2500000,0.012,5,30),
('LIF-002','Family Future','life','Long-term life protection example plan.',5000000,0.010,5,30);
