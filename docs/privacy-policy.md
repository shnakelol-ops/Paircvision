# Privacy Policy

**Version 1.1 — Beta · Last updated: 6 December 2026**

---

## 1. Who We Are

PáircVision is a coaching platform for Gaelic games, created and operated by **Seán Kelly**, an independent developer based in Ireland.

In this Privacy Policy, "PáircVision", "we", "us" and "our" refer to Seán Kelly, the developer and operator of the application.

If you have any questions about this Privacy Policy or how PáircVision handles information, you can contact us at: **paircvision@gmail.com**

---

## 2. What This Policy Covers

This policy explains what information is collected when you use PáircVision, how it is handled, where it is stored, and what rights you have under GDPR and applicable Irish law.

PáircVision is built on an architecture that is deliberately local-first: the coaching data you create stays on your own device. It is not uploaded to our servers.

---

## 3. The Short Version

- PáircVision does not create user accounts and the app does not ask for your name, email address, or any personal details. (If you choose to email us, see Section 5.3.)
- The coaching data you create — match statistics, player names, voice notes, training records, tactical boards — is stored in your browser, on your device, and is never sent to us or to any third party.
- The only personal data processed as part of providing the service is the standard technical information associated with delivering the application through our hosting provider, Vercel.
- We do not use analytics, advertising, tracking pixels, or any third-party services that profile your behaviour.
- We do not set cookies.

---

## 4. Information We Do Not Collect

PáircVision does not collect, receive, or store:

- Your name or email address through the app (we receive these only if you choose to email us — see Section 5.3)
- Login credentials or account information
- Your physical location or GPS data
- Payment card or banking information
- Advertising identifiers or device fingerprints
- Usage analytics, session recordings, or behavioural data
- The contents of your voice notes
- Your coaching data, match records, tactical boards, or training information
- Player names or any information you enter about players

None of this information is transmitted from your device to PáircVision or to any third party.

---

## 5. Information Collected When You Visit the App

### 5.1 Server Logs (Vercel)

When your browser loads PáircVision, your device makes a standard HTTP request to our hosting provider, Vercel Inc. (USA). Vercel's servers automatically record:

- Your IP address
- The date and time of the request
- Browser and operating system type (User-Agent string)
- The URL path requested
- The HTTP status code returned

We access these logs only to diagnose technical problems. We process this data on the basis of our **legitimate interests** under Article 6(1)(f) GDPR.

Vercel Inc. is a United States company, so this log data may be processed outside the European Economic Area. Vercel describes the safeguards it relies on for such transfers in its data processing terms (vercel.com/legal/dpa).

### 5.2 What Does Not Happen

Once the app has loaded, all further activity takes place entirely within your browser. No further data is sent to our servers or to any external service.

### 5.3 If You Email Us

If you email paircvision@gmail.com, we receive your email address, any name you include, and the content of your message. We use this only to reply and to deal with your question, feedback or privacy request. We process it on the basis of our **legitimate interests** in responding to people who contact us (Article 6(1)(f) GDPR) and, for privacy requests, to comply with our legal obligations (Article 6(1)(c) GDPR).

There is no fixed retention period. We keep correspondence only for as long as it is needed to deal with your message and any follow-up, and delete it when it is no longer needed. Our mailbox is hosted by Google (Gmail). You do not need to email us to use PáircVision.

---

## 6. Coaching Data You Create

### 6.1 Where It Goes

All coaching data is stored locally in your browser's built-in storage on your device. This includes:

- Saved matches, scores, and event logs
- Team and player names, jersey numbers, and positions
- Squad templates
- Text notes and voice note recordings
- Training session records, attendance, and per-player notes
- Tactical board diagrams and scenarios
- Player performance records
- Club crest images you upload

Unless you choose to export or share it, this data remains stored locally on your device. PáircVision never uploads your coaching data to our servers or to any third party.

### 6.2 How It Is Stored

**localStorage** — a key-value store in your browser where match records, notes, squad data, training sessions, and tactical boards are saved as text.

**IndexedDB** — a database built into your browser where voice note recordings (stored as WebM audio files) and club crest images you upload are stored.

Neither of these is a cookie. They are standard browser storage mechanisms used to make the app work offline and across sessions.

Browsers can also remove stored data on their own — for example when device storage is low or, in some browsers, after a long period of inactivity. Use Backup & Restore in Settings to keep a copy of anything important.

> **Important**
>
> PáircVision stores your coaching information locally on your device. Clearing your browser data, uninstalling the application, resetting your browser, or moving to a different device may permanently remove your saved information. Because this information is not stored on PáircVision's servers, we cannot recover it for you.

### 6.3 Player Names and Personal Information You Enter

PáircVision is designed so that coaching data remains on your own device and is not transmitted to our servers. In most cases, coaches or clubs remain responsible for the personal information they choose to record and manage within the app.

---

## 7. Voice Notes

If you choose to record a voice note, PáircVision will request microphone access from your browser. The app will not record anything until you grant permission.

- Audio is captured using your device's microphone.
- Recordings are stored as WebM audio files in your browser's IndexedDB storage, on your device only.
- Recordings are never uploaded to PáircVision or any server.
- You can delete individual voice notes at any time within the app.

Microphone access is optional. If you decline, all other features continue to work normally.

---

## 8. Coaching Clip Recording

PáircVision includes a feature to record the tactical board as a coaching video clip.

- The app captures the tactical board canvas as a video stream. Your camera is never used.
- You may optionally add microphone audio to accompany the recording.
- The resulting video file (MP4 or WebM) is held temporarily in your device's memory and downloaded or shared via your OS share function.
- The video is not stored by PáircVision and is not uploaded anywhere.

---

## 9. Exports, Downloads, and Sharing

- **PDF reports** — Generated entirely within your browser and downloaded to your device. Nothing is sent to a server.
- **PNG images** — Tactical board screenshots generated within your browser and downloaded or shared via your OS share sheet.
- **Video clips** — As described in Section 8.
- **Web Share** — Where available, the app uses your operating system's native share function. You choose the destination. PáircVision has no visibility into where you share it.
- **Backup files** — Backup & Restore in Settings downloads a .pvbackup file to your device containing your saved matches, squads, player names, notes and boards. The file is **not encrypted**; store and share it as you would any file containing player information. When you restore, the file you choose is read on your device only.

All export and sharing activity is initiated explicitly by you. Nothing is shared automatically in the background.

---

## 10. Browser Permissions

**Microphone**  
Requested when you tap the voice note record button. Used to capture audio memos. **Optional** — the app works fully without it.

**Storage (localStorage / IndexedDB)**  
Used automatically on first use to save coaching data locally. **Required** — necessary for the app to function.

**Service Worker / Cache**  
Used automatically to cache app files for offline use. **Optional** — standard PWA behaviour.

PáircVision does not request camera access, location data or notifications. It writes to your clipboard only when you tap Copy Image or Copy Email, and never reads it.

---

## 11. Coaches and Player Data

PáircVision is designed so that coaching data remains on your own device and is not transmitted to our servers. In most cases, coaches or clubs remain responsible for the personal information they choose to record and manage within the app.

- You should have a legitimate reason to collect and use player information.
- You should not record more information about players than is necessary for coaching purposes.
- If players or their parents ask about the information you hold, you should be able to respond.
- If a player or their parent or guardian asks you to delete their information, you should do so.

PáircVision provides the tools to delete squad data, training records, and notes within the app.

---

## 12. Children and Young Players

PáircVision is a coaching tool intended for use by adults in a coaching role.

- You, as the coach or club, are responsible for ensuring your use of minor players' information is appropriate and consistent with your obligations.
- Special care should be taken with any notes that touch on a player's health, injury, or personal circumstances.
- PáircVision does not impose age restrictions on the app itself, but coaches using it with youth squads carry responsibility for how they use the information they enter.

The Data Protection Commission (www.dataprotection.ie) and Sport Ireland's safeguarding resources provide further guidance.

---

## 13. Third-Party Services

The only third-party service involved in the operation of PáircVision is **Vercel Inc.**, which hosts and delivers the application files to your browser.

**Vercel Inc. (USA) — Hosting Provider**  
Receives: IP address, browser type, timestamp, URL, HTTP status — standard web server logs. Privacy policy: vercel.com/legal/privacy-policy

No other third-party services, analytics tools, advertising networks, or external APIs are used by the app. If you email us, your message is handled by email providers, including Google, which hosts our mailbox (see Section 5.3).

---

## 14. Open-Source Software

PáircVision makes use of a number of open-source software libraries to provide functionality within the application. These libraries operate entirely within your browser and do not receive, collect, or transmit your coaching data.

---

## 15. Cookies

PáircVision does not set cookies.

The app uses browser localStorage and IndexedDB to store your coaching data locally. These are not cookies and are not used for tracking or advertising. They are used solely to make the app function.

Under Irish data protection law, storing information in a user's browser is permitted without consent where it is strictly necessary for the provision of the service requested. The storage PáircVision uses falls within this category.

---

## 16. Your Rights Under GDPR

- **Right of access** — You have the right to know what personal data is held about you.
- **Right to erasure** — You have the right to request deletion of your personal data.
- **Right to rectification** — You have the right to have inaccurate data corrected.
- **Right to restriction** — You have the right to limit how your data is used.
- **Right to data portability** — You have the right to receive your personal data in a portable format.
- **Right to object** — You have the right to object to processing based on legitimate interests.

### How These Rights Apply in Practice

The only personal data that PáircVision's operator processes is the server log data described in Section 5.1 and any emails you send us (Section 5.3). To exercise any of the above rights in relation to that data, please contact us at **paircvision@gmail.com**. We aim to respond to privacy requests within one month.

For the coaching data you create within the app, that data exists only on your device. You can exercise control over it directly:

- Delete individual voice notes, matches, boards, and training sessions from within the app.
- Clear all app data by clearing your browser's local storage and site data in browser settings.
- Export coaching data using the PDF and PNG export features within the app.

### Complaints

You have the right to make a complaint to the **Data Protection Commission (DPC)**:

- Website: www.dataprotection.ie
- Phone: +353 (0)761 104 800
- Post: 21 Fitzwilliam Square South, Dublin 2, D02 RD28

---

## 17. Data Retention

**Server log data (Vercel):** Retained according to Vercel's standard log retention practices. We access these logs only to investigate technical issues.

**Support emails:** There is no fixed period. We keep them only for as long as needed to deal with your message and any follow-up, then delete them.

**Coaching data on your device:** There is no automatic expiry. Your data persists until you delete it within the app, clear your browser's stored data, or your browser removes it.

---

## 18. Changes to This Policy

If we make material changes, we will update the "Last updated" date and, where appropriate, display a notice within the app. We will not reduce your privacy rights without giving you clear notice.

---

## 19. Contact

For any question about this policy: **paircvision@gmail.com**

PáircVision is created and operated by Seán Kelly, an independent developer based in Ireland.
