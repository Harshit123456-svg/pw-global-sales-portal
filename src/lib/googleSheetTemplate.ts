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
 * - Automatic Student Photo Upload: Saves parent-uploaded student photos to Google Drive folder
 *   "PW Global - Student Photos" and embeds the image directly in the Google Sheet cell + Drive link!
 * - Automatic Sorting: New bookings are always kept at the top of the sheet (Row 2).
 * - Authenticity Audit: Highlights whether the parent genuinely signed from their own mobile device
 *   or if it was submitted from the counsellor's machine.
 */

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "ok",
    result: "success",
    version: "v3-upsert-with-drive-photo",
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

    var expectedHeaders = [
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
      "Timestamp (IST)",
      "Student Photo (Image)",
      "Student Photo (Drive Link)"
    ];
    
    // Auto-create header row if sheet is empty, or auto-append missing photo columns on existing sheets
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(expectedHeaders);
      var headerRange = sheet.getRange(1, 1, 1, expectedHeaders.length);
      headerRange.setFontWeight("bold");
      headerRange.setBackground("#0f172a");
      headerRange.setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    } else if (sheet.getLastColumn() < expectedHeaders.length) {
      var currentLastCol = sheet.getLastColumn();
      var missingCount = expectedHeaders.length - currentLastCol;
      var missingHeaders = expectedHeaders.slice(currentLastCol);
      var missingRange = sheet.getRange(1, currentLastCol + 1, 1, missingCount);
      missingRange.setValues([missingHeaders]);
      missingRange.setFontWeight("bold");
      missingRange.setBackground("#0f172a");
      missingRange.setFontColor("#ffffff");
    }

    // Upload student photo (Base64 Data URL) to Google Drive folder "PW Global - Student Photos"
    var photoDriveUrl = "";
    var photoDirectImgUrl = "";
    var incomingPhotoDataUrl = (data.photoUrl || "").toString().trim();

    if (incomingPhotoDataUrl.indexOf("data:image/") === 0 && incomingPhotoDataUrl.indexOf("base64,") !== -1) {
      try {
        var parts = incomingPhotoDataUrl.split("base64,");
        var headerMeta = parts[0] || "";
        var semiIdx = headerMeta.indexOf(";");
        var mimeType = (headerMeta.indexOf("data:") === 0 && semiIdx > 5)
          ? headerMeta.substring(5, semiIdx)
          : "image/jpeg";
        var ext = mimeType.indexOf("png") !== -1 ? "png" : "jpg";
        var bytes = Utilities.base64Decode(parts[1]);
        var safeStudent = (data.studentName || "Student").toString().replace(/[^a-zA-Z0-9_ -]/g, "").trim() || "Student";
        var safeId = (data.id || "PWG").toString().replace(/[^a-zA-Z0-9_-]/g, "");
        var fileName = safeId + "_" + safeStudent + "." + ext;
        var blob = Utilities.newBlob(bytes, mimeType, fileName);

        var folderName = "PW Global - Student Photos";
        var folders = DriveApp.getFoldersByName(folderName);
        var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);

        // Replace previous image if same student/booking re-submits
        var oldFiles = folder.getFilesByName(fileName);
        while (oldFiles.hasNext()) {
          oldFiles.next().setTrashed(true);
        }

        var driveFile = folder.createFile(blob);
        driveFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        var fileId = driveFile.getId();
        photoDriveUrl = driveFile.getUrl();
        photoDirectImgUrl = "https://drive.google.com/uc?export=view&id=" + fileId;
      } catch (driveErr) {
        photoDriveUrl = "Drive upload error: " + driveErr.toString();
      }
    } else if (incomingPhotoDataUrl.indexOf("http") === 0) {
      photoDriveUrl = incomingPhotoDataUrl;
      photoDirectImgUrl = incomingPhotoDataUrl;
    }
    
    // Format IST Timestamp
    var istTimestamp = data.submissionTimestampIST || Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy, hh:mm:ss a 'IST'");

    // Build row array (41 columns)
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
      istTimestamp,
      "",
      photoDriveUrl
    ];

    // Check if an entry already exists based on Booking ID & Student Email so parent signatures
    // update the existing row in-place instead of creating a duplicate row.
    var incomingId = (data.id || "").toString().trim().toUpperCase();
    var incomingEmail = (data.studentEmail || "").toString().trim().toLowerCase();
    var incomingPrevEmail = (data.previousStudentEmail || "").toString().trim().toLowerCase();
    var lastRow = sheet.getLastRow();
    var targetRow = -1;
    var photoImgCol = 39;
    var photoLinkCol = 40;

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
        else if (hdr.indexOf("student photo (image)") !== -1) photoImgCol = h;
        else if (hdr.indexOf("student photo (drive") !== -1) photoLinkCol = h;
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

      // Preserve counsellor's original Source of Lead & existing Drive link if incoming sync lacks them
      if (targetRow !== -1) {
        var existingSource = (existingData[targetRow - 2][sourceCol] || "").toString().trim();
        if (existingSource && (!data.sourceOfLead || data.sourceOfLead === "Direct Inquiry")) {
          newRow[4] = existingSource;
        }
        if (!photoDriveUrl && existingData[targetRow - 2][photoLinkCol]) {
          newRow[40] = existingData[targetRow - 2][photoLinkCol];
        }
      }
    }

    var writeRow = 2;
    if (targetRow !== -1) {
      // Write columns 1-39 & Drive Link (41) without overwriting existing cell image in Col 40 unless new photo uploaded
      sheet.getRange(targetRow, 1, 1, 39).setValues([newRow.slice(0, 39)]);
      sheet.getRange(targetRow, photoLinkCol + 1).setValue(newRow[40]);
      writeRow = targetRow;
    } else {
      // Insert row right below header (Row 2) so new entries appear on top!
      sheet.insertRowAfter(1);
      sheet.getRange(2, 1, 1, newRow.length).setValues([newRow]);
      writeRow = 2;
    }

    // Embed the student photo directly inside the Google Sheet cell (Col 40)
    if (incomingPhotoDataUrl || photoDirectImgUrl) {
      var imgCell = sheet.getRange(writeRow, photoImgCol + 1);
      try {
        if (typeof SpreadsheetApp.newCellImage === "function" && incomingPhotoDataUrl.indexOf("data:image/") === 0) {
          var cellImage = SpreadsheetApp.newCellImage()
            .setSourceUrl(incomingPhotoDataUrl)
            .setAltTextTitle((data.studentName || "Student") + " (" + (data.id || "") + ")")
            .build();
          imgCell.setValue(cellImage);
        } else if (photoDirectImgUrl) {
          imgCell.setFormula('=IMAGE("' + photoDirectImgUrl + '", 1)');
        }
        sheet.setRowHeight(writeRow, 64);
      } catch (imgErr) {
        if (photoDirectImgUrl) {
          imgCell.setFormula('=IMAGE("' + photoDirectImgUrl + '", 1)');
          sheet.setRowHeight(writeRow, 64);
        }
      }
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
      photoDriveUrl: photoDriveUrl,
      sorted: "newest_on_top"
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ result: "error", message: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
`.trim();
