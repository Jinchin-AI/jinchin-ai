# Website check report: issue #7

Date: 19 December 2026
Branch: `improve/website-7` (not merged yet)
Issue: https://github.com/Jinchin-AI/jinchin-ai/issues/7

## Summary

| Section | Passed | Open |
|---|---|---|
| 1.1 Frontend verification | 7 of 7 | 0 |
| 1.2 Feature testing | 12 of 13 | 1 (PDF upload) |

We found and fixed 9 bugs. PDF upload still does not work, because the live backend is an old version.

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

## Still open

1. **PDF upload.** The owner of the Modal account must redeploy the backend from `main`. Then test PDF upload again. With a simulated server reply, the steps after the PDF is read worked.
2. **Whole-number prices in a PDF.** A price such as `500` can still be sent if its line does not also show the quantity and the total.

## Not tested

- A real phone. Phone sizes were checked in Chrome.
- Scanned PDFs and photos of invoices.
- The live website with these fixes. They are not merged or deployed yet.

## Test data

The tests saved 4 items to the live database, all labelled `zztest sample ignore`. The project owner reported deleting them, and the downloaded test Excel file, after testing.
