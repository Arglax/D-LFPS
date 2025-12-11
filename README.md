# Domain-Level File Privatizer Script (D-LFPS)  
### Version 2.0 — Enterprise-Grade Google Drive Privacy Automation

D-LFPS is a high-performance Google Apps Script system that audits, privatizes, and classifies Google Drive files at scale using the Advanced Drive API.  
It enforces strict least-privilege access rules and automatically generates CSV audit logs.

---

# 📘 Table of Contents  
- [Features](#-features)  
- [Installation](#-installation)  
- [Permissions Setup](#-permissions-setup)  
- [How to Run](#-how-to-run)  
- [Diagnostic Mode](#-diagnostic-mode)  
- [Batch Processing Model](#-batch-processing-model)  
- [Reporting](#-reporting)  
- [Limitations](#-limitations)  
- [License](#-license)  

---

# 🚀 Features
### 🔍 Drive-Wide Audit
- Detects exposed/shared/public files  
- Identifies editors, viewers, domain ACLs  
- Detects Shared Drive files and UP-domain involvement  

### 🔒 Automated Privacy Enforcement
- Removes all external editors/viewers  
- Removes domain-sharing  
- Enforces private ACL (`PRIVATE` / `NONE`)  

### 🛡 Fault-Tolerant Execution
- 25-minute safe batch limit  
- Crash-proof state storage  
- Automatic CSV + email on failure  

### 📊 Diagnostic Mode
- Classifies 5,000 owned files  
- Reports private, public, shared, domain-exposed, inaccessible files  

---

# 🛠 Installation
## Step 1 — Create a New Apps Script Project
1. Go to **https://script.google.com**  
2. Select **New Project**  
3. Paste the full D-LFPS script into the editor  
[![Installation Guide](misc/img/img_installguide1.png)](misc/img/img_installguide1.png)  

---

# 🔧 Permissions Setup
## Step 2 — Enable Advanced Drive API
1. In left sidebar, click **Services**  
2. Click the **+** button  
3. Add **Drive API (Advanced)**  
[![Installation Guide](misc/img/img_installguide3.png)](misc/img/img_installguide2.png)  

## Step 3 — Authorize Scopes
Run any function once:
```
runPrivatizerBatch()
```
![Installation Step Screenshot](misc/img/img_installguide3.png)
[![Installation Guide](misc/img/img_installguide4.png)](misc/img/img_installguide4.png)   
Approve access to:
- Google Drive metadata  
- File permissions  
- MailApp (email sending)  
[![Installation Guide](misc/img/img_installguide5.png)](misc/img/img_installguide5.png)   
---

# ▶️ How to Run
## Start Privatizer:
```
runPrivatizerBatch()
```
[![Installation Guide](misc/img/img_installguide6.png)](misc/img/img_installguide6.png)  

## Set Auto-Restart (Recommended)
Create a trigger:
1. Click **Triggers**  
2. Add Trigger → choose `runPrivatizerBatch`  
3. Set **Time-driven → Every minute**  
[![Installation Guide](misc/img/img_installguide7.png)](misc/img/img_installguide7.png)  

This enables automatic batch continuation until all files are processed.

---

# 🧪 Diagnostic Mode
### Read-only security audit:
```
runDiagnosticScan()
```

Generates:
- CSV: file classifications  
- Email summary of private/shared/public distribution  
[![Diagnostic Mode](misc/img/img_DiagnosticRunSample.png)](misc/img/img_DiagnosticRunSample.png) 
---

# 🌀 Batch Processing Model
- Each run lasts up to 25 minutes  
- Writes progress to `PrivatizerState.json`  
- Resumes exactly where it left off  
- Prevents re-processing files  

[![Normal Mode](misc/img/img_DLFPSRunSample.png)](misc/img/img_DLFPSRunSample.png) 
---

# 📨 Reporting
Each run produces:
- CSV log (PRIVATIZED / SKIPPED / FAILED)  
- Summary metrics:  
  - Privatized count  
  - Skipped count  
  - Failure percentage  
  - Average processing time  
  - Fastest/slowest file  
- Observations based on processing behavior  

CSV is saved to Drive and emailed to the user.
[![Results](misc/img/img_DLFPSResultSample.png)](misc/img/img_DLFPSResultSample.png) 
---

# ⚠️ Limitations
D-LFPS cannot modify:
- Files not owned by the user  
- Shared Drives without Manager privileges  
- Admin-enforced restrictions  
- Vault-protected or system-generated files  

Apps Script Constraints:
- Max runtime ~30 minutes  
- Requires batching for large Drives  

---

# 📄 License
MIT License  
Author: **Master Ian**

If you find D-LFPS useful, please share or star the repository.  
