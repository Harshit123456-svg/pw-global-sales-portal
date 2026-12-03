export const GOOGLE_APPS_SCRIPT_TEMPLATE = `
/**
 * ==============================================================================
 * PHYSICSWALLAH GLOBAL - ADMISSIONS & SALES GOOGLE SHEET INTEGRATION (IST + AUDIT)
 * ==============================================================================
 * 
 * INSTRUCTIONS TO DEPLOY:
 * 1. Open Google Sheets (https://sheets.new) in your Google account.
 * 2. Name your sheet: "PW Global - Admissions Master Sheet".
 * 3. Click "Extensions" > "Apps Script".
 * 4. Select all existing text in the editor, delete it, and paste this entire code.
 * 5. Click "Deploy" (blue button at top right) > "New deployment".
 * 6. Click the gear icon (⚙️) next to "Select type", and choose "Web app".
 * 7. Configure EXACTLY as follows:
 *    - Description: "PW Global Sales Webhook"
 *    - Execute as: "Me"
 *    - Who has access: "Anyone" (⚠️ CRITICAL: Must be "Anyone", NOT "Only myself" or restricted to domain to prevent HTTP 401)
 * 8. Click "Deploy" > Click "Authorize access" > Choose your Google account > 
 *    Click "Advanced" > Click "Go to PW Global Sales Webhook (unsafe)" > Click "Allow".
 * 9. Copy the "Web app URL" (⚠️ Must end with "/exec", do NOT copy the "/dev" test URL).
 * 10. Paste into PW Global Portal Settings and click "Test & Save Connection"!
 * 
 * FEATURES:
 * - Timestamps are automatically converted & saved in Indian Standard Time (IST - UTC+05:30).
 * - Smart Row Upsert (No Duplicates): When the parent signs the agreement, updates the existing entry
 *   in-place matching Booking ID and Student Email instead of inserting a duplicate row!
 * - Automatic Sorting: New bookings are always kept at the top of the sheet (Row 2).
 * - Authenticity Audit: Highlights whether the parent genuinely signed from their own mobile device
 *   or if it was submitted from the counsellor's machine.
 */

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "ok",
    result: "success",
    version: "v2-upsert-in-place",
    message: "PhysicsWallah Global Admissions Webhook is ONLINE, HEALTHY & ACCESSIBLE!",
    timestampIST: Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy, hh:mm:ss a 'IST'")
  })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var data = {};
    
    if (e.postData && e.postData.contents) {
      data = JSON.parse(e.postData.contents);
    } else if (e.parameter) {
      data = e.parameter;
    }

    // 1. ACTION: DISPATCH EMAIL (Parent OTP Code & Signed Admission Confirmation)
    if (data.action === "send_email" || data.action === "send_otp") {
      var recipients = Array.isArray(data.recipients) ? data.recipients.join(",") : (data.recipients || data.to || "");
      if (recipients) {
        MailApp.sendEmail({
          to: recipients,
          subject: data.subject || "PhysicsWallah Global - Admission Verification",
          htmlBody: data.html || data.body || "",
          name: "PhysicsWallah Global Admissions"
        });
        return ContentService.createTextOutput(JSON.stringify({ 
          result: "success", 
          action: "email_sent", 
          recipients: recipients 
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    
    // Auto-create header row if sheet is empty
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        "Booking ID", 
        "Sale Date (IST)", 
        "Academic Year", 
        "Sales Representative", 
        "Source of Lead (Internal)",
        "Authenticity Audit (Who Filled)", 
        "Parent Device & IP Audit",
        "Student Name", 
        "Father Name", 
        "Grade", 
        "Student Email (Access Locked)", 
        "Parent Email",
        "Parent Phone", 
        "Origin Country", 
        "Country of Residence", 
        "City",
        "Program Selection", 
        "Group Hours", 
        "Course Start Date", 
        "Course End Date",
        "Product Enrolled (Batch)", 
        "Course Price", 
        "Sold Price", 
        "Discount", 
        "Discount %",
        "Full Paid?", 
        "Amount Paid", 
        "Due Amount", 
        "Due Date",
        "Terms Accepted?", 
        "Parent Legal Signature", 
        "Signed At (IST)",
        "Current School", 
        "Mock Score", 
        "Target Score", 
        "Target Month", 
        "Target School",
        "Admission Status", 
        "Timestamp (IST)"
      ]);
      
      // Professional styling for header
      var headerRange = sheet.getRange(1, 1, 1, 39);
      headerRange.setFontWeight("bold");
      headerRange.setBackground("#0f172a");
      headerRange.setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }
    
    // Format IST Timestamp
    var istTimestamp = data.submissionTimestampIST || Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy, hh:mm:ss a 'IST'");

    // Build row array (39 columns)
    var newRow = [
      data.id || "",
      data.saleDate || "",
      data.academicYear || "",
      data.salesRepresentative || "",
      data.sourceOfLead || "",
      data.authenticityBadge || (data.status === "completed" ? "Verified" : "Pending Signature"),
      data.deviceAuditInfo || "",
      data.studentName || "",
      data.fatherName || "",
      data.grade || "",
      data.studentEmail || "",
      data.parentEmail || "",
      data.parentPhone || "",
      data.originCountry || "",
      data.countryOfResidence || "",
      data.city || "",
      data.programSelection || "",
      data.groupHours || "",
      data.courseStartDate || "",
      data.courseEndDate || "",
      data.productEnrolled || "",
      data.coursePrice || "",
      data.soldPrice || "",
      data.discount || "",
      (typeof data.discountPercent === "string" && data.discountPercent.indexOf("%") !== -1) ? data.discountPercent : ((data.discountPercent || 0) + "%"),
      data.fullAmountPaid || "",
      data.amountPaid || "",
      data.dueAmount || "",
      data.dueDate || "",
      data.termsAccepted ? "YES" : "NO",
      data.parentLegalSignature || "",
      data.signedAtIST || "",
      data.currentSchool || "",
      data.mockTestScore || "",
      data.targetScore || "",
      data.targetExamMonth || "",
      data.targetSchool || "",
      data.status === "completed" ? "CONFIRMED" : "PENDING_PARENT_SIGNATURE",
      istTimestamp
    ];

    // Check if an entry already exists based on Booking ID & Student Email so parent signatures
    // update the existing row in-place instead of creating a duplicate row.
    var incomingId = (data.id || "").toString().trim().toUpperCase();
    var incomingEmail = (data.studentEmail || "").toString().trim().toLowerCase();
    var incomingPrevEmail = (data.previousStudentEmail || "").toString().trim().toLowerCase();
    var lastRow = sheet.getLastRow();
    var targetRow = -1;

    if (lastRow >= 2) {
      var lastCol = Math.max(sheet.getLastColumn(), newRow.length);
      var headerValues = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      var idCol = 0;
      var emailCol = 10;
      var sourceCol = 4;
      var statusCol = 37;

      for (var h = 0; h < headerValues.length; h++) {
        var hdr = (headerValues[h] || "").toString().trim().toLowerCase();
        if (hdr === "booking id") idCol = h;
        else if (hdr.indexOf("student email") !== -1) emailCol = h;
        else if (hdr.indexOf("source of lead") !== -1) sourceCol = h;
        else if (hdr.indexOf("admission status") !== -1) statusCol = h;
      }

      var existingData = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

      // Priority 1: Match by Booking ID AND Student Email (scans from Row 2 / latest entry first)
      if (incomingId && (incomingEmail || incomingPrevEmail)) {
        for (var r = 0; r < existingData.length; r++) {
          var rowId = (existingData[r][idCol] || "").toString().trim().toUpperCase();
          var rowEmail = (existingData[r][emailCol] || "").toString().trim().toLowerCase();
          if (rowId === incomingId && ((incomingEmail && rowEmail === incomingEmail) || (incomingPrevEmail && rowEmail === incomingPrevEmail))) {
            targetRow = r + 2;
            break;
          }
        }
      }

      // Priority 2: Match by Booking ID (covers Generate Parent Link where Student Email was blank initially)
      if (targetRow === -1 && incomingId) {
        for (var r = 0; r < existingData.length; r++) {
          var rowIdOnly = (existingData[r][idCol] || "").toString().trim().toUpperCase();
          if (rowIdOnly === incomingId) {
            targetRow = r + 2;
            break;
          }
        }
      }

      // Priority 3: When parent confirms admission, fallback to latest pending row matching Student Email
      if (targetRow === -1 && data.status === "completed" && (incomingEmail || incomingPrevEmail)) {
        for (var r = 0; r < existingData.length; r++) {
          var rowEmailOnly = (existingData[r][emailCol] || "").toString().trim().toLowerCase();
          var rowStatus = (existingData[r][statusCol] || "").toString().trim().toUpperCase();
          if ((rowStatus === "" || rowStatus.indexOf("PENDING") !== -1) && ((incomingEmail && rowEmailOnly === incomingEmail) || (incomingPrevEmail && rowEmailOnly === incomingPrevEmail))) {
            targetRow = r + 2;
            break;
          }
        }
      }

      // Preserve counsellor's original Source of Lead if incoming is blank or defaulted to "Direct Inquiry"
      if (targetRow !== -1) {
        var existingSource = (existingData[targetRow - 2][sourceCol] || "").toString().trim();
        if (existingSource && (!data.sourceOfLead || data.sourceOfLead === "Direct Inquiry")) {
          newRow[4] = existingSource;
        }
      }
    }

    var writeRow = 2;
    if (targetRow !== -1) {
      sheet.getRange(targetRow, 1, 1, newRow.length).setValues([newRow]);
      writeRow = targetRow;
    } else {
      // Insert row right below header (Row 2) so new entries appear on top!
      sheet.insertRowAfter(1);
      sheet.getRange(2, 1, 1, newRow.length).setValues([newRow]);
      writeRow = 2;
    }

    // Color code authenticity on the written row
    var auditCell = sheet.getRange(writeRow, 6);
    if ((data.authenticityBadge || "").indexOf("Genuine") !== -1) {
      auditCell.setBackground("#dcfce7").setFontColor("#166534").setFontWeight("bold");
    } else if ((data.authenticityBadge || "").indexOf("Same IP") !== -1) {
      auditCell.setBackground("#fee2e2").setFontColor("#991b1b").setFontWeight("bold");
    } else {
      auditCell.setBackground(null).setFontColor(null).setFontWeight("normal");
    }

    return ContentService.createTextOutput(JSON.stringify({
      result: "success",
      id: data.id,
      action: targetRow !== -1 ? "updated_existing_row" : "inserted_new_row",
      row: writeRow,
      sorted: "newest_on_top"
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ result: "error", message: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
`.trim();
