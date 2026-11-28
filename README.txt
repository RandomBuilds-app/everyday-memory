EVERYDAY MEMORY — Prototype 1
============================

Features:
- Save pasted notes/messages, links, phone numbers, and image screenshots.
- Simple category suggestions.
- Basic extraction suggestions for dates, bring/carry items, dress-up requirements, events and holidays.
- Search across saved content.
- Assign an optional date to a memory (e.g. a school dress-up day).
- Home screen defaults to today and shows only memories assigned to today.
- Choose another date to see that day’s items, or tap “All memories” to remove date filtering.
- “Nothing planned for this date” appears when the selected date has no saved items.
- Edit and delete memories.
- Local storage in your browser using IndexedDB.

Privacy:
This prototype stores data locally in the browser on the device where it is used.
It does not upload your memories to a server.
Important: browser data can be lost if you clear browser storage. This is an experiment, not yet a backup solution.

How to run:
1. For a quick preview, open index.html in a modern browser (some PWA features require hosting over HTTPS or localhost).
2. For full install/offline functionality, host these files on a static HTTPS site.
3. Once hosted, open it in Chrome on Android and use menu > Add to Home screen / Install app.

Limitations:
- Images are stored, but OCR (reading text inside screenshots) is not included yet.
- Extraction is rule-based and intentionally simple; always check suggested dates/details.
- Reminders/notifications and cloud sync are not included in Prototype 1.

Date logic update: Saved date is recorded separately from the optional event/relevant date. Dates explicitly found in pasted text can be suggested automatically; the user can override the date. The homepage date filter uses the relevant date only.
