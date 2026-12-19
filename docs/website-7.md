# Website check report: issue #7

Date: 19 December 2026
Branch: `improve/website-7` (not merged yet)
Issue: https://github.com/Jinchin-AI/jinchin-ai/issues/7

## Summary

| Section | Passed | Open |
|---|---|---|
| 1.1 Frontend verification | 7 of 7 | 0 |
| 1.2 Feature testing | 12 of 13 | 1 (PDF upload) |
| TODO 1 Automatic approval | 6 of 6 | 0 |
| TODO 2 Confidence badge | 5 of 5 | 0 |
| TODO 3 Server status | 4 of 4 | 0 |
| TODO 4 Eight-digit codes | 6 of 6 | 0 |
| TODO 5 Incomplete Excel exports | 6 of 6 | 0 |
| TODO 6 Retry for unfinished products | 7 of 7 | 0 |
| TODO 7 Excel and history messages | 5 of 5 | 0 |
| TODO 8 Uploaded files | 9 of 9 | 0 |
| TODO 9 API errors | 6 of 6 | 0 |
| TODO 10 Clarification questions | 6 of 6 | 0 |
| TODO 11 API mock responses | 6 of 6 | 0 |
| TODO 12 API documentation | 10 of 10 | 0 |
| TODO 18 Complete user journeys | 6 of 6 scenarios | 0 |
| TODO 19 Database integration | 10 of 10 | 0, but 1 SQL script to run |

Checks 1.1 and 1.2 found 9 bugs, and all 9 are fixed. TODO 1 to 12, 18 and 19 are finished, and each has its own section below. PDF upload still does not work, because the live backend is an old version.

## 1.1 Frontend verification

| Task | Result |
|---|---|
| Run the frontend locally | Pass |
| Check browser console for errors | Pass, no errors |
| Run TypeScript checks | Pass |
| Run ESLint | Pass |
| Run production build | Pass |
| Check all navigation links | Pass |
| Check desktop and mobile layouts | Pass after 6 fixes |

### Bugs fixed

| Where | Problem | Now |
|---|---|---|
| Phone, invoice results | The table was cut off, hiding part of the code and the button that opens a row | Each row fits the screen |
| Phone, menu and header | "Түүх" was cut off and the header took three lines | The menu fits. On narrow phones the system status is a green dot |
| Phone, whole page | The page could scroll sideways | No sideways scrolling |
| Phone, "Нэг бараа" | The search box was too narrow to read | The box uses the full width |
| Phone, invoice summary | The summary box stayed on screen and covered the results | It scrolls with the page |
| Desktop, "Түүх" | The "Шинэчлэх" button dropped onto its own line | It stays on the same line |

## 1.2 Feature testing

| Test | Result | What we saw |
|---|---|---|
| Classify one English product | Pass | Stainless steel kitchen sink: 7324.10.00 |
| Classify one Mongolian product | Pass | Хүүхдийн хуванцар тоглоом машин: 9503.00.00 |
| Classify an ambiguous product | Pass | "Women's dress" was marked "Шалгах" and the site asked a question |
| Answer a clarification question | Pass | "Knitted" moved the dress from 6204 to 6104 |
| Upload an Excel invoice | Pass | 4 items read. No price or supplier name was sent |
| Upload a CSV invoice | Pass | 3 items read. No price or supplier name was sent |
| Upload a PDF invoice | **Fail** | The live backend has no PDF feature |
| Paste multiple product descriptions | Pass | 4 items read, and the empty line was skipped |
| Change an AI-recommended code | Pass | Office desk: 9403.30 changed to 9403.60 |
| Send a product for senior review | Pass | The item appeared in "Ахлахад илгээсэн" |
| Resolve a review using test data | Pass | The item left the queue and its note was saved |
| Verify saved history | Pass | All 4 test items were saved with the right codes and status |
| Download and inspect Excel output | Pass after 1 fix | The original sheet was kept. Codes, status and reasons were correct |

### Bugs fixed

| Where | Problem | Now |
|---|---|---|
| PDF upload | Prices with no currency sign were sent to the server, although the page promises they are not | They are hidden in the browser first |
| PDF upload | The error said to try again later, which could not help | It says to use Excel or CSV |
| Excel download | Quantities were saved as text, so Excel could not add them up | Quantities are numbers |

## TODO 1: Automatic approval

File: `frontend/src/lib/rows.ts`

**Problem:** a product approved before could become "Бэлэн" even when the current AI result had a warning.

**Now:** any warning means "Шалгах". The earlier code is shown as a suggestion, and the clerk decides.

| Situation | Status |
|---|---|
| High confidence, no warnings | 🟢 Бэлэн |
| Low confidence (below 70%) | 🟠 Шалгах |
| Clarification required | 🟠 Шалгах |
| Gemini unavailable | 🟠 Шалгах |
| Conflicting supplier code | 🟠 Шалгах |
| Multiple national codes | 🟠 Шалгах |

From 70% to 90%, an item can still be "Бэлэн" if it has no warnings and a past approval or the supplier's code agrees, or the user has answered the AI's question. A Mongolian description can also be "Бэлэн" from 80% if the AI and the search pick the same code.

### Related bugs fixed

| Problem | Now |
|---|---|
| A code with several 8-digit codes could be approved without picking one | The clerk must pick one first |
| A previously approved item sent to the senior was not saved to the review queue on Excel download | It is saved |
| Answering a question made the site forget the earlier approval | The earlier approval is kept |

## TODO 2: Confidence badge

File: `frontend/src/components/confidence-badge.tsx`

**Problem:** the badge on "Нэг бараа" looked only at the confidence number, so it could be green when the backend asked for a review.

| Task | Now |
|---|---|
| Respect `needs_review` | "Шалгах", even at 95% confidence |
| Handle `confidence: null` | "Шалгах", and the tooltip says the confidence was not calculated |
| No green badge when review is required | Green only when there are no warnings |
| Consistent status words | Both pages and the Excel file use the same words. Both pages use the same rule |
| Tooltip | Explains the status and the percentage. Opens on hover, keyboard focus or tap |

Users will see more "Шалгах" on this page than before, because it now follows the stricter invoice rule.

## TODO 3: Server status

File: `frontend/src/components/server-status.tsx`

**Problem:** the header said "Систем бэлэн" even when Gemini was disabled.

| Indicator | Text | When |
|---|---|---|
| 🟢 | Систем бэлэн | Backend is ok and Gemini is configured |
| 🟡 | Зөвхөн хайлтын горим | Backend is ok, but Gemini is disabled |
| 🔴 | Холболт тасарсан | No connection, an error, or an unusable reply |
| ⚪ | Холбогдож байна… | Waiting for the reply |

Clicking the indicator still checks again. Since TODO 18 it also checks again by itself when a real request shows the opposite of what it says.

## TODO 4: Eight-digit codes

Files: `frontend/src/lib/rows.ts`, `components/invoice.tsx`, `components/result-card.tsx`

**Problem:** a code with no 8-digit code could still be "Бэлэн". On "Нэг бараа", an item with several 8-digit codes could be approved without picking one.

| Task | Now |
|---|---|
| One valid 8-digit code | Selected automatically |
| Several 8-digit codes | The user must pick one before approving, on both pages |
| No 8-digit code | Always "Шалгах", and it cannot be approved. The user picks another code or sends it to the senior |
| 7-digit headings | Never offered and never accepted |
| Leading zeros | Kept on screen, in the Excel download and in saved data |
| Code must belong to the 6-digit code | Checked every time. Changing the 6-digit code clears the old 8-digit code |

The tariff data was checked too: all 5,612 codes have at least one 8-digit code, and every 8-digit code belongs to its 6-digit code.

### Related changes

| Where | Before | Now |
|---|---|---|
| Supplier codes in Excel | `09012100` stored as a number became `9012100` and was read as `9012.10` | Read as `0901.21` |
| "Кодууд" copy button | Copied a 6-digit code when the 8-digit one was missing | Leaves that line empty and shows how many are missing |
| Excel download | Showed a plain 6-digit code | Shows "(8 орон дутуу)" after it |
| History CSV | Excel dropped the leading zero | The zero is kept |
| Invoice rows | A picked 8-digit code could not be changed easily | It can be changed in the row details |

## TODO 5: Incomplete Excel exports

File: `frontend/src/components/invoice.tsx` (counting rules in `frontend/src/lib/batch.ts`)

**Problem:** with 7 products uploaded and 1 failed, the Excel file could be downloaded with only 6.

| Task | Now |
|---|---|
| Original product count | Stored when classification starts |
| Completed and remaining products | Counted and shown, for example "7 бараанаас 6" |
| Excel download | Off until every product is classified. The "Кодууд" copy button is off too |
| Unprocessed products | The number is shown, and each one is listed as "Ангилаагүй" |
| Retry | One button classifies only the remaining products. Finished rows and manual changes stay |

This also applies when the user presses "Зогсоох". If the server returns fewer results than products, the site now shows an error instead of risking codes on the wrong products.

There is no partial download. If the server stays down, the user must wait and retry before downloading.

## TODO 6: Retry for unfinished products

Files: `frontend/src/components/invoice.tsx`, `frontend/src/lib/api.ts`

**Problem:** the retry button from TODO 5 worked, but reaching the server's request limit (HTTP 429: 300 products a minute, 3,000 an hour) stopped the whole invoice.

| Task | Now |
|---|---|
| Successful classifications | Kept. A retry only adds the missing products |
| Manual corrections | Kept, also when they are made while the rest is still loading |
| Quantities and supplier information | Kept for every product, including the retried ones |
| Retry only unfinished products | Finished products are not sent again |
| Duplicate requests | Only one run at a time. A double click sends one request |
| Cancellation | "Зогсоох" works at once, also while preparing or waiting. Finished products stay |
| HTTP 429 | The site shows a countdown, then continues by itself. It waits up to 3 times in a row |

If the server asks for more than 2 minutes (the hourly limit), the site does not wait. It shows the reason and keeps the retry button.

Also fixed:

- Supplier codes were dropped without a message when the server was busy, and after the first 200 different codes.
- A late answer to a question could overwrite a manual change, or land on a new invoice.
- An old run could change the results of a newer one.

If the user presses "Зогсоох" while 6 products are being classified, the server may still finish those 6. They are sent again on retry, so they can count twice toward the limit.

## TODO 7: Excel and history-saving messages

Files: `frontend/src/components/invoice.tsx`, `frontend/src/lib/decisions.ts` (which rows to save: `frontend/src/lib/export-history.ts`)

**Problem:** the download and the history save shared one message, and it was hidden while any row was "Шалгах". A failed save could go unnoticed.

| Task | Now |
|---|---|
| Separate statuses | The Excel download and the history save each have their own message |
| Database errors | Always shown, with the reason. A save with no answer for 20 seconds is also an error |
| Review warnings | Unchanged, and shown together with the new messages |
| Retry | "Дахин хадгалах" saves again without downloading the file again |
| Duplicate records | Each record gets its id before it is sent, and the database skips an id it already has |

Also fixed:

- Clicking "Excel татах" twice quickly could download and save twice.
- The single-item page ("Нэг бараа") had the same risk of duplicates when saving again after an error.
- The note about not copying the original file now shows only for Excel uploads.

If the user starts a new invoice or closes the page before saving again, the unsaved records are lost. The Excel file is not affected.

## TODO 8: Validate uploaded files

Files: `frontend/src/lib/spreadsheet.ts` (file checks in `frontend/src/lib/file-check.ts`)

**Problem:** only an empty file and a wrong file extension had a clear message. Other bad files gave an English error or wrong products.

| Case | Now |
|---|---|
| Empty Excel file | Refused. A file with only a header row is refused too |
| Incorrect format | The contents are checked, not only the name. Old `.xls` and password-protected files get their own advice |
| No description column | Refused, with advice on how to name the column |
| Empty rows | Ignored. A row with data but no description is left out, and its row number is shown |
| Corrupted file | Refused with one clear message (Excel, PDF, pictures) |
| Too many products | More than 1,000 products, or a file over 20 MB, is refused |
| Long descriptions | Only the first 1,000 characters are used, as on the server. The user sees which products |
| Mongolian CSV | UTF-8, UTF-16 and Windows-1251 are read, with Ө and Ү. Letters already lost in the file are pointed out |
| Wrong columns | The header is found below title lines. If no header names the description, the user is asked to check the choice |

Also fixed:

- The supplier's name could be picked as the product description and sent to the server.
- An inch mark (`Monitor 24"`) in a CSV could swallow the rows after it.
- "Total" rows, and notes under them such as bank details, were sent as products.
- A first product such as "Notebook" could be mistaken for a header and lost.
- A cover sheet before the invoice sheet is skipped.
- A PDF with more than 20 pages was cut without a message.
- The same file can be chosen again after it is corrected.

## TODO 9: API error handling

File: `frontend/src/lib/api.ts`

**Problem:** many errors shared one general message, and an unusable server reply could show an English error or break the page.

| Error | Message |
|---|---|
| 401 | Системийн тохиргоонд алдаа гарлаа. |
| 413 | Хүсэлтийн хэмжээ хэтэрсэн байна. |
| 422 | Барааны тайлбараа шалгана уу. |
| 429 | Хэт олон хүсэлт илгээсэн байна. Түр хүлээнэ үү. |
| 500 and any other status | Серверт алдаа гарлаа. |
| 502 | Сервертэй холбогдож чадсангүй. |
| 503 | Үйлчилгээ түр боломжгүй байна. |
| 504 | Хүсэлтийн хугацаа хэтэрлээ. |

| Task | Now |
|---|---|
| Network failures | The user is asked to check the internet connection, also when it drops while the reply is read |
| Malformed responses | Refused with a clear message: not JSON, or a result without a valid 6-digit code or candidate list |
| Missing results | Refused with a clear message |
| Response count | Must equal the number of products sent. Supplier codes are different: the server leaves out codes it does not know |
| Retry-After | Read as seconds or as a date. The message says how long to wait |
| User input | Text, files and finished products stay. If the server fails on a PDF or picture, one button tries the same file again |

The retry button on "Нэг бараа" is hidden for 401, 413 and 422, because sending the same request again cannot help.

## TODO 10: Clarification questions

Files: `frontend/src/components/lookup.tsx`, `invoice.tsx`, `result-card.tsx` (shared rules in `frontend/src/lib/clarify.ts`, shared display in `components/clarify-steps.tsx`)

**Problem:** on an invoice, answering a second question dropped the first answer. On "Нэг бараа", the result disappeared while an answer was processed, and was lost if it failed.

| Task | Now |
|---|---|
| Buttons during processing | Off until the answer is processed. A double click sends one request |
| Selected answer | Highlighted, and shown in the progress message |
| Previous answers | Kept on screen, and all sent together with the next answer. If the same question is asked again, the latest answer counts |
| Previous and updated classification | Shown under each answer, for example "6204.43.00 → 6104.42.00", or a note that the code did not change |
| Failed reclassification | The old result stays, with the reason and a button that sends the same answer again |
| Another question | The item stays "Шалгах", and the new question is shown |

Also fixed:

- If Gemini failed while processing an answer, the search's guess replaced the AI's result. Now it counts as a failure, and the user can retry.
- When an earlier approval had a different code, the answer buttons were shown without their question.
- With a very long description, the server could cut the answer off.
- On phones, the answer box on "Нэг бараа" was too narrow to type in.

On "Нэг бараа", the search box now keeps the user's own text, without the answers added to it. The Excel file and the history record all the answers.

## TODO 11: API mock responses

Folder: `frontend/src/lib/mocks/` (used by the `/api` route)

**Problem:** the website could not be developed or checked without the real backend.

To use a mock, add `JINCHIN_MOCK=clarification` (any name below) to `frontend/.env.local`, then run `npm run dev`.

| Mock | What the website shows |
|---|---|
| `success` | A "Бэлэн" result |
| `server-error` | Error 500, and the server status is offline |
| `clarification` | A question with two answers. Any answer gives the `success` result |
| `retrieval-only` | Gemini failed, so only the search's guess is shown |
| `low-confidence` | A 45% result to check |
| `multiple-national-codes` | Four 8-digit codes to pick from |
| `missing-national-code` | No 8-digit code, so it cannot be approved |

The codes and their texts are real tariff data. The confidence numbers and reasons are made up, and each reason starts with "Туршилтын хариу" (test reply).

| Protection | How |
|---|---|
| Production | Mocks work only with `npm run dev`. The production build leaves them out, even if `JINCHIN_MOCK` is set |
| Misspelled name | Shows an error. It never uses the real backend by mistake |
| Live history | A mock result cannot be saved |

PDF and picture reading has no mock.

## TODO 12: API documentation

File: `docs/API.md` (in Mongolian, as before)

**Problem:** the document described an older backend.

| Task | Now |
|---|---|
| `/extract` | Request, reply, limits and errors |
| 429 and rate limits | 300 units a minute and 3,000 an hour per user, what each request costs, and `Retry-After` |
| `prompt_version`, `tariff_edition` | What they mean and when they change |
| `confidence_signals`, `llm_confidence` | Every signal, and how far it lowers the confidence |
| `notes_used` | The chapter notes given to the AI, not proof that it used them |
| ML-only fallback | When it happens, how to recognise it, and which fields are missing |
| Batch processing | 6 products at a time, same order, one reply at the end. The website sends 25 at a time |
| Examples | Success, fallback, 401, 422, 429 and 502 |

Also added: the secret key, 401, 413, 502 and 503, and a note that the live backend is an older version. The example steps were outdated and are corrected.

The examples were compared with the replies of the real backend code, run with a fake AI and a fake search.

**Bug found, not fixed:** if Gemini replies with a list instead of an object, the whole `/classify` request fails with 500, not only that product. The fix belongs in `backend/agent.py`.

## TODO 18: Complete user journeys

Each scenario was run from start to end in the browser (Brave), on a production build. All steps pass.

| Scenario | Result | What we saw |
|---|---|---|
| A. Successful classification | Pass | 5 products uploaded, 5 codes with 8 digits and a reason each. The Excel file has all 5 rows with the same codes, and the original invoice sheet. All 5 are in the history |
| B. Ambiguous classification | Pass | "Эрэгтэй хөвөн цамц" gave 6205.20.00 and the question "сүлжмэл үү, эсвэл нэхмэл оёмол уу?". "Сүлжмэл" changed it to 6105.10.00 with a new reason. Approved and saved |
| C. Human review | Pass | AI said 6105.10, the broker chose 6109.10 and sent it. The senior changed it back to 6105.10 with a note. The history shows 6105.10, the note and "Хянаж шийдсэн" |
| D. Backend failure | Pass after 1 fix | The message is "Сервертэй холбогдож чадсангүй." The text (single product) and the file (invoice) stay. Trying again works once the server is back |
| E. Gemini failure | Pass | No percentage on the page or in Excel; the tooltip says "тооцоогүй". Every product is "Шалгах", and the other codes can be opened and picked |
| F. Batch failure | Pass | 6 of 7 products stay. "Excel татах" and "Кодууд" are disabled. Retry sends only product 7, the first 6 codes do not change, and the Excel file has all 7 |

### Bug fixed

| Where | Problem | Now |
|---|---|---|
| Header, server status | After the server came back, the header stayed red ("Холболт тасарсан") even when a new classification worked. It also stayed green when the server stopped later | It checks again when a request shows the opposite. It does not check on a timer, so Modal can still sleep |

Files: `health.ts`, `api.ts`, `server-status.tsx`. 5 new tests.

### What was real and what was simulated

- **Real:** the website, and the AI backend on Modal with Gemini in A, B, C, the retry in D, and F.
- **Local copy:** the database. It was a temporary Postgres built from `docs/supabase*.sql` with the same access rules, behind a small stand-in for the Supabase API. Nothing was saved to the live database.
- **Simulated:** the failures in D, E and F.
- **Excel files:** in A the button made a real browser download, and the downloaded data was checked. In E and F the file was caught inside the page and checked the same way. None of them was opened in Excel itself.

### Seen, not changed

- In C, the history does not show that the broker had chosen 6109.10: the senior's code replaces it. The old 8-digit code also stays in the database (item 4 in "Still open").
- In E, the single-product page still writes "Мэдүүлэгт бичих код" above a code marked "Шалгах".

## TODO 19: Database integration

File: `frontend/src/lib/decisions.ts`

**Live** is the real Supabase project. **Local** is a temporary Postgres built from `docs/supabase*.sql`, used with the real `decisions.ts`.

| Check | Result | Where | What we saw |
|---|---|---|---|
| Anonymous sign-in | Pass | Live | Works. The publishable key without sign-in cannot read or write |
| Accepted decisions are saved | Pass | Local | Saved with the user's id |
| Review decisions are saved | Pass | Local | Saved, and shown in the queue |
| Resolved decisions are updated | Pass | Local | New code, note, time and senior's id are stored |
| Previous decisions load | Pass | Live | All 89 rows, the review queue and the memory load |
| Duplicates are prevented | Pass | Local | Saving twice, two saves at once, and a retry after a lost answer each leave one row |
| Clear error on failure | Pass after 3 fixes | Local | See below |
| 8-digit codes | Pass; needs the new script | Local | 09012100 keeps its first zero. See "To do" |
| Model and prompt versions | Pass | Local | Stored when supplied, empty when not |
| Migrations | Pass | Live | `v2_1` and `v2_2` are both applied: all columns exist, and the access rules work |

No row was added or changed in the live database. Reading and sign-in used a few anonymous sessions, like normal visitors. The live access rules were tested with requests that cannot store anything. Saving was not tested on the live database with this code.

### Bugs fixed

| Problem | Now |
|---|---|
| If the database did not answer at all, history and the queue loaded forever, and an invoice was never classified | The pages stop after 20 seconds with a message. Classification waits 8 seconds, then continues without past decisions |
| If two seniors resolved the same item, the second one saw a technical English error | "Энэ барааг аль хэдийн шийдсэн байна. Жагсаалтаа шинэчилнэ үү." |
| When the database refused a request, only its English text was shown | A Mongolian message, with the English text in brackets |

### To do with the backend teammate

1. **Run `docs/supabase_v2_3_resolved_nat_code.sql`** in Supabase → SQL Editor. When a senior changes the 6-digit code, it clears the old 8-digit code, which no longer fits. Tested locally, not run on the live database. No live row has this problem today.
2. **Redeploy Modal.** The old backend does not send the model, prompt version or tariff edition, so all 89 live rows have these empty.

### Seen, not changed

- The history and the queue each load the newest 200 rows. With more, older rows and their counts are missing.
- Two pairs of rows from 10 December look like double saves. They are older than the duplicate fix.

## How TODO 1 to 12 were tested

- 154 automated tests pass. One of them checks 4,320 combinations for the approval rule. Run them with `npm test` in `frontend` (Node 22.18 or newer).
- TypeScript, ESLint and the production build pass.
- The duplicate rule was checked on a temporary local database built from `docs/supabase*.sql`.
- The main cases were checked in Chrome with fake data. Nothing was saved to the database.
- All 7 mocks were requested from a running development server. A production server started with `JINCHIN_MOCK=success` ignored it.
- The badge tooltip fits on screen from 320 to 900px wide, and the header from 320 to 1200px.

## Still open

1. **PDF upload.** The owner of the Modal account must redeploy the backend from `main`. Then test PDF upload again. With a simulated server reply, the steps after the PDF is read worked.
2. **Whole-number prices in a PDF.** A price such as `500` can still be sent if its line does not also show the quantity and the total.
3. **Expired Gemini key or used-up quota.** The server status stays green, because the backend only reports whether a key is set. The items are still marked "Шалгах". Fixing this needs a backend change.
4. **Senior review.** If the senior changes the 6-digit code, the old 8-digit code stays in the database. Running `docs/supabase_v2_3_resolved_nat_code.sql` fixes it (TODO 19).
5. **Pasting copied codes into Excel.** Excel may drop a leading zero from pasted codes. The Excel download does not have this problem.
6. **Unexpected Gemini reply.** One badly shaped reply fails the whole `/classify` request (see TODO 12). Fixing this needs a small backend change.

## Not tested

- A real phone. Phone sizes were checked in Chrome.
- Scanned PDFs and photos of invoices.
- In the browser: a conflicting supplier code (covered by the automated tests) and the 3 related bugs in TODO 1 (only the 8-digit rule has an automated test).
- The supplier code and History CSV fixes in Excel itself. Reading supplier codes has automated tests; the CSV does not.
- The real server's request limit (TODO 6) and real server errors (TODO 9), and real AI questions with the new answer steps (TODO 10). They were tested with fake replies.
- Saving again to the live database after an error (TODO 7). On the single-item page this was not tested in the browser.
- Real customer invoices (TODO 8). The test files were made up.
- The live website with these fixes. They are not merged or deployed yet.

## Test data

The tests saved 4 items to the live database, all labelled `zztest sample ignore`. The project owner reported deleting them, and the downloaded test Excel file, after testing. The history count went from 93 back to 89, which matches.
