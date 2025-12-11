/**
 * Domain-Level File Privatizer Script (D-LFPS)
 * Version: 2.0 (Master A)
 *
 * Features:
 * - Fast Drive.Files.list() pagination to fetch user-owned files
 * - Resumable 25-minute batch privatizer (state saved to Drive)
 * - Detailed CSV logs saved to Drive and emailed to user
 * - Performance metrics (per-file timing, avg, fastest, slowest, throughput)
 * - Diagnostic mode (read-only) scanning up to DIAG_FETCH_MAX owned files
 * - Observations/heuristics in summary
 * - Safe defaults: PRIV_FETCH_MAX=2000, DIAG_FETCH_MAX=5000, PAGE_SIZE=1000
 *
 * Prerequisites: Enable Advanced Drive API in Apps Script Services.
 */

/* ---------------------- CONFIG ---------------------- */
var STATE_FILENAME = "PrivatizerState.json";
var BATCH_MAX_MINUTES = 25;            // runtime per batch
var BATCH_MAX_MS = BATCH_MAX_MINUTES * 60 * 1000;
var PRIV_FETCH_MAX = 2000;            // how many owned files to fetch per run
var DIAG_FETCH_MAX = 5000;            // diagnostic scan size
var PAGE_SIZE = 1000;                 // Drive API page size (max 1000)

/* ------------------ PRIVATIZER BATCH ------------------ */
/**
 * Main batch runner.
 * - Fetches owned files (fast)
 * - Processes up to PRIV_FETCH_MAX entries or until time limit
 * - Saves state and sends CSV report on completion or handled error
 */
function runPrivatizerBatch() {
  var me = Session.getActiveUser().getEmail();
  var START_TS = new Date().getTime();

  var state = loadState(STATE_FILENAME);
  if (!state.processed) state.processed = {}; // fileId -> true

  var logRows = [];
  logRows.push(["Status", "File ID", "File Name", "Reason", "Processing Time (ms)"]);

  var perFileTimes = [];
  var totals = {
    privatized: 0,
    skipped: 0,
    failed: 0,
    scanned: 0,
    processedThisRun: 0,
    runtimeSec: 0
  };

  Logger.log("D-LFPS Privatizer batch started by: " + me + " at " + new Date().toLocaleString());

  try {
    // Fast fetch owned file metadata
    var filesList = fastFetchOwnedFiles(PRIV_FETCH_MAX);
    Logger.log("Privatizer: fetched " + filesList.length + " owned file entries for evaluation.");

    for (var i = 0; i < filesList.length; i++) {
      // Check time limit
      var now = new Date().getTime();
      if (now - START_TS > BATCH_MAX_MS) {
        Logger.log("Privatizer: batch time limit reached, ending loop.");
        break;
      }

      // Soft-stop flag check
      if (checkStopFlag()) {
        Logger.log("Privatizer: stop.flag detected — exiting loop safely.");
        break;
      }

      // sendstatus.flag handling (optional instantaneous progress email)
      if (checkSendStatusFlag()) {
        try {
          sendProgressEmail(totals, perFileTimes, state, me, "sendstatus.flag triggered");
        } catch (eps) {
          Logger.log("Error sending instant status email: " + eps.toString());
        }
      }

      var meta = filesList[i];
      var fileId = meta.id;
      var fileName = meta.name || "(no name)";
      totals.scanned++;

      // Skip if already processed
      if (state.processed[fileId]) {
        totals.skipped++;
        logRows.push(["SKIPPED", fileId, fileName, "Already processed (previous run)", 0]);
        continue;
      }

      var fileStart = new Date().getTime();

      // Load file object
      var file;
      try {
        file = DriveApp.getFileById(fileId);
      } catch (eLoad) {
        var elapsedErr = new Date().getTime() - fileStart;
        perFileTimes.push(elapsedErr);
        totals.failed++;
        totals.processedThisRun++;
        state.processed[fileId] = true; // mark to avoid repeated failures
        logRows.push(["FAILED", fileId, fileName, "Cannot load file: " + eLoad.toString(), elapsedErr]);
        continue;
      }

      // If already private — skip and mark processed
      var alreadyPrivate = false;
      try {
        var editors = file.getEditors();
        var viewers = file.getViewers();
        var access = file.getSharingAccess();
        if (editors.length === 0 && viewers.length === 0 && access === DriveApp.Access.PRIVATE) {
          alreadyPrivate = true;
        }
      } catch (eCheck) {
        // If inspection fails, we'll attempt to privatize (best-effort)
      }

      if (alreadyPrivate) {
        var elapsed = new Date().getTime() - fileStart;
        perFileTimes.push(elapsed);
        totals.skipped++;
        totals.processedThisRun++;
        state.processed[fileId] = true;
        logRows.push(["SKIPPED", fileId, fileName, "Already private", elapsed]);
        continue;
      }

      // Attempt to privatize the file
      try {
        // Remove editors except owner (best-effort with inner try/catch)
        try {
          file.getEditors().forEach(function(u) {
            try {
              if (u.getEmail() !== me) file.removeEditor(u);
            } catch (inner) {}
          });
        } catch (eEditors) {}

        // Remove viewers except owner
        try {
          file.getViewers().forEach(function(u) {
            try {
              if (u.getEmail() !== me) file.removeViewer(u);
            } catch (inner) {}
          });
        } catch (eViewers) {}

        // Force sharing to private
        try {
          file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        } catch (shareErr) {
          var elapsed = new Date().getTime() - fileStart;
          perFileTimes.push(elapsed);
          totals.failed++;
          totals.processedThisRun++;
          state.processed[fileId] = true; // avoid infinite retry
          logRows.push(["FAILED", fileId, fileName, "setSharing failed: " + shareErr.toString(), elapsed]);
          continue;
        }

        // Success
        var elapsed = new Date().getTime() - fileStart;
        perFileTimes.push(elapsed);
        totals.privatized++;
        totals.processedThisRun++;
        state.processed[fileId] = true;
        logRows.push(["PRIVATIZED", fileId, fileName, "Set to private", elapsed]);

      } catch (eFinal) {
        var elapsed = new Date().getTime() - fileStart;
        perFileTimes.push(elapsed);
        totals.failed++;
        totals.processedThisRun++;
        state.processed[fileId] = true;
        logRows.push(["FAILED", fileId, fileName, eFinal.toString(), elapsed]);
      }
    } // end for

    // finalize
    totals.runtimeSec = Math.round((new Date().getTime() - START_TS) / 1000);
    saveState(STATE_FILENAME, state);
    finalizeAndSend(logRows, perFileTimes, totals, state, me, false);

    Logger.log("Privatizer batch finished normally. This run processed: " + totals.processedThisRun);

  } catch (fatal) {
    // fail-safe: save state and send whatever we have
    totals.runtimeSec = Math.round((new Date().getTime() - START_TS) / 1000);
    try {
      saveState(STATE_FILENAME, state);
      finalizeAndSend(logRows, perFileTimes, totals, state, me, true);
    } catch (nested) {
      Logger.log("Error during fail-safe finalize: " + nested.toString());
    }
    Logger.log("Privatizer fatal error: " + fatal.toString());
  }
}

/* ------------------ DIAGNOSTIC MODE (READ-ONLY) ------------------ */
/**
 * Scans the first DIAG_FETCH_MAX owned files and classifies them.
 * Produces a CSV and an email summary. Does NOT modify files.
 */
function runDiagnosticScan() {
  var me = Session.getActiveUser().getEmail();
  var START_TS = new Date().getTime();

  var fetched = fastFetchOwnedFiles(DIAG_FETCH_MAX);
  Logger.log("Diagnostic: fetched " + fetched.length + " owned entries.");

  var stats = {
    scanned: 0,
    notPrivate: 0,
    alreadyPrivate: 0,
    inSharedDrive: 0,
    inUPOrg: 0,
    loadFailed: 0
  };

  var rows = [];
  rows.push(["File ID", "File Name", "Is Private", "In Shared Drive", "UP Domain Present", "Notes"]);

  for (var i = 0; i < fetched.length; i++) {
    var meta = fetched[i];
    var fileId = meta.id;
    var fileName = meta.name || "(no name)";
    stats.scanned++;

    // quick shared-drive detection
    var inShared = !!meta.driveId;

    try {
      var file = DriveApp.getFileById(fileId);
      var editors = [];
      var viewers = [];
      try { editors = file.getEditors().map(function(u){return u.getEmail();}); } catch(e) {}
      try { viewers = file.getViewers().map(function(u){return u.getEmail();}); } catch(e) {}
      var access = file.getSharingAccess();
      var isPrivate = (editors.length === 0 && viewers.length === 0 && access === DriveApp.Access.PRIVATE);

      // detect UP domain presence via collaborators or via permission entries
      var upRelated = false;
      for (var e1=0; e1<editors.length; e1++) {
        if (editors[e1] && editors[e1].toLowerCase().indexOf("@up.edu.ph") !== -1) upRelated = true;
      }
      for (var v1=0; v1<viewers.length; v1++) {
        if (viewers[v1] && viewers[v1].toLowerCase().indexOf("@up.edu.ph") !== -1) upRelated = true;
      }

      // extra check: Drive API permissions (domain-level)
      try {
        var fullMeta = Drive.Files.get(fileId, {fields: "permissions"});
        if (fullMeta && fullMeta.permissions) {
          for (var p=0; p<fullMeta.permissions.length; p++) {
            var perm = fullMeta.permissions[p];
            if (perm.type === "domain" && perm.domain && perm.domain.toLowerCase().indexOf("up.edu.ph") !== -1) {
              upRelated = true;
            }
          }
        }
      } catch(eperm) {
        // ignore permission read errors
      }

      if (isPrivate) stats.alreadyPrivate++; else stats.notPrivate++;
      if (inShared) stats.inSharedDrive++;
      if (upRelated) stats.inUPOrg++;

      rows.push([fileId, fileName, isPrivate ? "Yes" : "No", inShared ? "Yes" : "No", upRelated ? "Yes" : "No", "OK"]);

    } catch (eLoad) {
      stats.loadFailed++;
      rows.push([fileId, fileName, "", "", "", "Load failed: " + eLoad.toString()]);
    }
  }

  var totalTime = Math.round((new Date().getTime() - START_TS) / 1000);

  // Build CSV + summary
  var csvRows = [["Diagnostic scan - first " + fetched.length + " owned files"], []]
    .concat(rows)
    .concat([[], ["--- SUMMARY ---"],
      ["Scanned", stats.scanned],
      ["Not private (shared/public)", stats.notPrivate],
      ["Already private", stats.alreadyPrivate],
      ["In Shared Drives", stats.inSharedDrive],
      ["UP domain related", stats.inUPOrg],
      ["Load failures", stats.loadFailed],
      ["Scan runtime (s)", totalTime]
    ]);

  var csv = csvRows.map(function(r){ return r.map(wrapCSV).join(","); }).join("\n");
  var name = "DiagnosticScan_" + new Date().toISOString().replace(/[:.]/g, "-") + ".csv";
  var file = DriveApp.createFile(name, csv, MimeType.CSV);

  var body = "Drive Diagnostic Scan completed.\n\n" +
             "Scanned: " + stats.scanned + "\n" +
             "Not private (shared/public): " + stats.notPrivate + "\n" +
             "Already private: " + stats.alreadyPrivate + "\n" +
             "In Shared Drives: " + stats.inSharedDrive + "\n" +
             "UP domain related: " + stats.inUPOrg + "\n" +
             "Load failures: " + stats.loadFailed + "\n" +
             "Scan runtime (s): " + totalTime + "\n\n" +
             "Detailed CSV attached.";

  MailApp.sendEmail({to: me, subject: "Drive Diagnostic Scan - " + new Date().toISOString(), body: body, attachments: [file]});
  Logger.log("Diagnostic scan complete. Email sent to " + me);
}

/* ------------------ HELPERS ------------------ */

/**
 * fastFetchOwnedFiles(maxFiles)
 * Uses Advanced Drive API (Drive.Files.list) to fetch up to maxFiles owned by the user.
 * Returns array of file metadata objects {id, name, driveId?}
 */
function fastFetchOwnedFiles(maxFiles) {
  var collected = [];
  var nextPageToken = null;
  var fetched = 0;

  do {
    var resp = Drive.Files.list({
      q: "'me' in owners",
      pageSize: PAGE_SIZE,
      fields: "nextPageToken, files(id, name, driveId)",
      pageToken: nextPageToken
    });

    if (!resp || !resp.files) break;

    for (var i = 0; i < resp.files.length; i++) {
      collected.push(resp.files[i]);
      fetched++;
      if (fetched >= maxFiles) break;
    }

    nextPageToken = resp.nextPageToken;
    if (!nextPageToken || fetched >= maxFiles) break;
  } while (true);

  return collected;
}

/* ------------------ STATE HANDLING ------------------ */

/**
 * loadState(filename) -> returns parsed JSON or default object
 */
function loadState(filename) {
  try {
    var it = DriveApp.getFilesByName(filename);
    if (it.hasNext()) {
      var f = it.next();
      try {
        var content = f.getBlob().getDataAsString();
        return JSON.parse(content);
      } catch (e) {
        return { processed: {} };
      }
    } else {
      return { processed: {} };
    }
  } catch (e) {
    return { processed: {} };
  }
}

/**
 * saveState(filename, stateObj)
 * Overwrites existing state file by trashing old and creating new
 */
function saveState(filename, stateObj) {
  try {
    var it = DriveApp.getFilesByName(filename);
    if (it.hasNext()) {
      var old = it.next();
      try { old.setTrashed(true); } catch (e) {}
    }
  } catch (e) {}

  DriveApp.createFile(filename, JSON.stringify(stateObj), MimeType.PLAIN_TEXT);
}

/* ------------------ FLAGS / CONTROL ------------------ */

/**
 * checkStopFlag()
 * Create a Drive file named "stop.flag" to request safe stop. The function detects it and exits.
 */
function checkStopFlag() {
  try {
    var it = DriveApp.getFilesByName("stop.flag");
    return it.hasNext();
  } catch (e) {
    return false;
  }
}

/**
 * checkSendStatusFlag()
 * Create a Drive file named "sendstatus.flag" to request immediate progress email.
 * The flag file is trashed after detection.
 */
function checkSendStatusFlag() {
  try {
    var it = DriveApp.getFilesByName("sendstatus.flag");
    if (it.hasNext()) {
      try {
        var f = it.next();
        f.setTrashed(true);
      } catch (e) {}
      return true;
    }
  } catch (e) {}
  return false;
}

/* ------------------ REPORTING & CSV ------------------ */

/**
 * finalizeAndSend(logRows, perFileTimes, totals, state, email, isError)
 * Builds CSV log, appends summary & observations, creates Drive CSV file, and emails it.
 */
function finalizeAndSend(logRows, perFileTimes, totals, state, email, isError) {
  var totalFilesForTiming = perFileTimes.length;
  var sumMs = totalFilesForTiming ? perFileTimes.reduce(function(a,b){return a+b;},0) : 0;
  var avgMs = totalFilesForTiming ? (sumMs/totalFilesForTiming).toFixed(1) : 0;
  var fastest = totalFilesForTiming ? Math.min.apply(null, perFileTimes) : 0;
  var slowest = totalFilesForTiming ? Math.max.apply(null, perFileTimes) : 0;
  var processedEver = Object.keys(state.processed || {}).length;
  var processedThis = totals.processedThisRun || 0;
  var totalTimeSec = totals.runtimeSec || Math.round((new Date().getTime() - (totals._startTS||0))/1000);

  function pct(x, total) { if (!total) return "0.0"; return ((x/total)*100).toFixed(1); }

  var pctPriv = pct(totals.privatized, processedThis);
  var pctSkip = pct(totals.skipped, processedThis);
  var pctFail = pct(totals.failed, processedThis);

  // Observations heuristics
  var obs = [];
  if (processedThis === 0) obs.push("No files required action in this batch.");
  else {
    if (parseFloat(pctPriv) > 80) obs.push("Most processed files were privatized successfully.");
    if (parseFloat(pctFail) > 10) obs.push("Notable failure rate — organization restrictions likely.");
    if (parseFloat(pctSkip) > 60) obs.push("Majority of processed items were skipped (already private or previously done).");
  }

  // Summary lines appended to CSV
  logRows.push([]);
  logRows.push(["--- SUMMARY ---"]);
  logRows.push(["Run timestamp", new Date().toISOString()]);
  logRows.push(["Batch runtime (seconds)", totalTimeSec]);
  logRows.push(["Scanned this run", totals.scanned || 0]);
  logRows.push(["Privatized", totals.privatized + " (" + pctPriv + "%)"]);
  logRows.push(["Skipped", totals.skipped + " (" + pctSkip + "%)"]);
  logRows.push(["Failed", totals.failed + " (" + pctFail + "%)"]);
  logRows.push(["Processed this run", processedThis]);
  logRows.push(["Cumulative processed", processedEver]);
  logRows.push(["Average processing time (ms)", avgMs]);
  logRows.push(["Fastest (ms)", fastest]);
  logRows.push(["Slowest (ms)", slowest]);
  logRows.push(["Observations", obs.join(" | ")]);

  // Build CSV text
  var csv = logRows.map(function(r){ return r.map(wrapCSV).join(","); }).join("\n");
  var ts = new Date().toISOString().replace(/[:.]/g, "-");
  var fname = "PrivatizerLog_" + ts + ".csv";
  var file = DriveApp.createFile(fname, csv, MimeType.CSV);

  // Build friendly email body
  var body = "Domain-Level File Privatizer Script (D-LFPS) - Batch Report\n\n" +
             "Timestamp: " + new Date().toLocaleString() + "\n" +
             "Batch runtime: " + (totalTimeSec) + " seconds\n\n" +
             "SUMMARY\n" +
             "- Privatized: " + totals.privatized + " (" + pctPriv + "%)\n" +
             "- Skipped: " + totals.skipped + " (" + pctSkip + "%)\n" +
             "- Failed: " + totals.failed + " (" + pctFail + "%)\n" +
             "- Processed this run: " + processedThis + "\n" +
             "- Cumulative processed: " + processedEver + "\n\n" +
             "OBSERVATIONS\n" + (obs.length ? obs.join("\n") : "None") + "\n\n" +
             "CSV log attached.\n" +
             "Note: If execution was forcibly stopped with the red STOP button, no final report can be produced. Use scheduled triggers or create a stop.flag file to terminate safely.\n";

  var subj = (isError ? "[ERROR] " : "") + "D-LFPS Batch Report — " + new Date().toISOString();

  MailApp.sendEmail({to: email, subject: subj, body: body, attachments: [file]});
  Logger.log("Privatizer report saved to Drive as " + fname + " and emailed to " + email);
}

/* ------------------ PROGRESS EMAIL (on-demand) ------------------ */
function sendProgressEmail(totals, perFileTimes, state, email, note) {
  var totalFiles = perFileTimes.length;
  var sum = totalFiles ? perFileTimes.reduce(function(a,b){return a+b;},0) : 0;
  var avg = totalFiles ? (sum/totalFiles).toFixed(1) : 0;

  var body = "D-LFPS Progress Update" + (note ? " - " + note : "") + "\n\n" +
             "Scanned this run: " + totals.scanned + "\n" +
             "Privatized this run: " + totals.privatized + "\n" +
             "Skipped this run: " + totals.skipped + "\n" +
             "Failed this run: " + totals.failed + "\n" +
             "Average processing time (ms): " + avg + "\n" +
             "Cumulative processed: " + Object.keys(state.processed || {}).length + "\n";

  MailApp.sendEmail({to: email, subject: "D-LFPS Progress Update - " + new Date().toISOString(), body: body});
  Logger.log("Sent progress email to " + email);
}

/* ------------------ UTIL ------------------ */
function wrapCSV(v) {
  if (v === null || v === undefined) return "";
  var s = v.toString();
  if (s.indexOf(",") >= 0 || s.indexOf("\"") >= 0 || s.indexOf("\n") >= 0) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}
