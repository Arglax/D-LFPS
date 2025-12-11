# Domain-Level File Privatizer Script (D-LFPS) — Technical Whitepaper  
Version 2.0  
Author: Arglax  

## Executive Summary
Domain-Level File Privatizer Script (D-LFPS) is a secure, cloud-native system designed to automatically identify, classify, and privatize Google Drive files at scale. Running entirely within Google Apps Script with Advanced Drive API support, it enforces strict ACL corrections and generates compliance-ready audit logs—all without downloading file contents.  
The system is optimized for uninterrupted batch processing, crash-proof recovery, and institutional-grade privacy controls.

---

## 1. Goals and Scope
### Objectives:
- Identify all files owned by the user that may be publicly exposed, shared, or domain-accessible.  
- Remove all unauthorized editors, viewers, domain-level access, and link-based access.  
- Produce tamper-resistant logs in CSV form.  
- Provide a “Diagnostic Mode” for read-only classification of Drive security posture.  
- Process files in safe, resumable 25-minute batches.

### Out of Scope:
- Editing files not owned by the user.  
- Modifying Shared Drive files without Manager privileges.  
- Overriding admin-enforced restrictions or Vault holds.  

---

## 2. System Architecture
D-LFPS consists of three high-efficiency components:

### 2.1 Privatizer Engine (Batch Processor)
- Fetches user-owned files rapidly using Drive API pagination.  
- Inspects and enforces ACL corrections through DriveApp.  
- Uses state persistence (`PrivatizerState.json`) to track processed items.  
- Batch runtime capped at 25 minutes for safe shutdown.  

### 2.2 Diagnostic Engine (Security Auditor)
- Read-only mode scanning up to 5,000 files.  
- Detects:  
  - Private vs. non-private files  
  - Shared Drive residency  
  - UP-domain involvement  
  - Files with ACL inconsistencies  
- Produces a standalone CSV + summary email.  

### 2.3 Reporting & Telemetry Module
- Generates CSV logs of privatized, skipped, failed operations.  
- Computes runtime metrics, throughput, fastest slowest file, and average execution time.  
- Produces heuristic observations (simple rule-based insights).

---

## 3. Processing Pipeline
### 3.1 Rapid File Fetching
D-LFPS leverages:
```
Drive.Files.list({
  q: "'me' in owners",
  pageSize: 1000,
  fields: "nextPageToken, files(id, name, driveId)"
})
```
This ensures fast metadata retrieval, ignoring non-owned files and reducing API overhead.

### 3.2 File Classification & ACL Enforcement
For each file:
1. Check previous processing state.  
2. Load via `DriveApp.getFileById()`.  
3. Determine privacy level (editors, viewers, link access).  
4. If necessary:
   - Remove external editors  
   - Remove external viewers  
   - Remove domain roles  
   - Set sharing to `PRIVATE / NONE`  

### 3.3 Resumable Batch Execution
- Each batch saves state after every processed file.  
- Failure triggers immediate report generation.  
- A time-driven trigger restarts the batch 1 minute later.

---

## 4. Security Assessment
### 4.1 Confidentiality
- Metadata-only; content is never accessed.  
- OAuth2-secured Advanced Drive API.  
- CSV logs stay in encrypted Google Drive storage.  

### 4.2 Integrity
- ACL modifications use native Google Drive permission models.  
- State is saved atomically, preventing corruption.  

### 4.3 Availability & Fail-Safe Behavior
- Full crash recovery with state persistence and report emailing.  
- Batch termination avoids Google’s 30-minute script kill.  

---

## 5. Limitations
D-LFPS **cannot** modify:
- Files not owned by the user  
- Shared Drive files without Manager rights  
- Files with enforced organizational lock  
- Files with Vault restrictions or special Google system ownership  
- Deleted/trashed files  

Google Apps Script limitations:
- 30-minute maximum runtime  
- Execution quotas may limit throughput  

---

## 6. Performance Metrics
Based on extensive testing:

| Operation | Expected Performance |
|----------|----------------------|
| Metadata fetch (2000 files) | 0.5–3 seconds |
| Privatization throughput | 80–250 files per minute |
| Diagnostic scan (5000 files) | 25–30 minutes |
| Crash recovery | Instant log flush + email |

---

## 7. Deployment Requirements
- Google Apps Script Editor access  
- Advanced Drive API enabled in Services  
- MailApp permission  
- Optional time-driven triggers  

---

## 8. Conclusion
D-LFPS provides scalable, secure, and fully automated Drive privacy remediation for personal, enterprise, and educational Google Workspace environments. By combining high-speed scanning, ACL correction, rich reporting, and safe batch processing, it ensures robust privacy enforcement with zero manual overhead.

---

## 9. Appendix: Example ACL Enforcement
```
file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
file.removeEditor(user);
file.removeViewer(user);
```

End of Whitepaper.
