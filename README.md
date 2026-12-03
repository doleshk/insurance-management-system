# Insurance Management System (Educational Prototype)

A role-based insurance workflow prototype built with HTML, CSS, JavaScript, Node.js, Express and MySQL.

> **Academic-use safeguard:** All plans and records are fictional. Premium estimates are illustrative. Payments are simulated and do not collect money. This is not an insurer, policy administration platform, financial service or source of real insurance advice.

## 1. Requirements
- Windows 10/11, macOS or Linux
- Node.js 18+ and npm
- MySQL Server 8+ and MySQL Workbench (Workbench is optional)

## 2. Install
1. Install Node.js from https://nodejs.org/.
2. Install MySQL Server from https://dev.mysql.com/downloads/mysql/.
3. Extract this project ZIP.
4. Open the extracted `insurance-management-system` folder in VS Code.
5. Open a terminal in that folder and run:

```bash
npm install
```

## 3. Create database
Open MySQL Workbench, connect to your local server, open `database/schema.sql`, and execute the entire script. It creates the `insurance_management` database, five normalized core tables and fictional sample plans.

## 4. Configure environment
Copy `.env.example` to a new file named `.env`. Set your local MySQL password in `DB_PASSWORD`. Change `JWT_SECRET` to a long random value. Do not upload `.env` to GitHub.

Example:
```env
PORT=3000
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=insurance_management
JWT_SECRET=use_a_long_random_secret_here
```

## 5. Start the app
```bash
npm start
```
Open http://localhost:3000 in your browser. Keep the terminal running while you use the app.

## 6. Create demo roles
Register a normal account in the browser. To create Agent and Admin demo accounts, register two more accounts, then run these SQL statements in MySQL Workbench (replace the emails with the exact emails you registered):

```sql
USE insurance_management;
UPDATE users SET role='agent' WHERE email='agent@example.com';
UPDATE users SET role='admin' WHERE email='admin@example.com';
```
Log out and log back in after changing a role. Example fictional login credentials are not pre-seeded; you choose the passwords during registration.

## 7. Main workflows
- Policyholder: register/login → compare plans → calculate premium → enroll → simulate payment → submit claim.
- Agent: log in with an Agent role → view subscriptions assigned to that agent and claims → move claims through review.
- Renewal reminders: dashboard lists active policies ending within the next 30 days; this is an on-screen reminder, not an email/SMS notification.
- Admin: log in with an Admin role → view summary → manage claim workflow and inspect records.
- Claims transition through `submitted → under_review → approved/rejected → paid`. Invalid transitions are rejected by the API.

## 8. Core API routes
| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create policyholder account |
| POST | `/api/auth/login` | Login |
| GET | `/api/policies` | List active plans |
| POST | `/api/premium/quote` | Calculate illustrative premium |
| POST | `/api/subscriptions` | Enroll in a plan |
| POST | `/api/payments/simulate` | Create simulated receipt and activate subscription |
| GET | `/api/subscriptions` | List permitted subscriptions |
| GET | `/api/payments` | List payment receipts |
| GET | `/api/renewals` | List active policies ending within 30 days |
| POST | `/api/claims` | Submit a claim |
| GET | `/api/claims` | List claims visible to the role |
| PATCH | `/api/claims/:id/status` | Agent/admin claim review |
| GET | `/api/admin/summary` | Admin summary |

## 9. Validation rules
- Coverage must be positive and cannot exceed the plan's maximum cover.
- Tenure must fall within the plan's configured minimum and maximum.
- Payment can only be simulated for a pending subscription.
- A claim requires an active policy, positive amount no greater than sum insured, a reason, and an incident date on or after policy start and not in the future.
- Claim status changes must follow the defined state transitions.

## 10. Database tables
- `users`: identity, hashed password and role.
- `policies`: sample product definitions.
- `subscriptions`: customer enrollment and coverage period.
- `payments`: simulated premium transaction and receipt reference.
- `claims`: claim request, review status and reviewer.

## 11. Known prototype limitations / next improvements
This is a learning starter, not production software. Before any real deployment, add HTTPS, CSRF protection where applicable, rate limiting, strict schema validation, audit logs, password reset, email verification, document upload with malware scanning, pagination, automated tests, migrations, robust agent/customer assignment, renewal scheduler/notifications, and professional security review. Do not enter real personal, health, vehicle or financial data.
