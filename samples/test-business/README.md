# Test business: Mitti & Co.

A made-up pottery shop for trying the knowledge base uploads and the AI drafts.

## 1. Brand (type into the Brand card)

- **Brand name:** Mitti & Co.
- **About:** Handmade pottery from Khurja, Uttar Pradesh. Kulhads, mugs, planters and dinnerware, shaped and glazed by hand. Ships across India.

## 2. Upload the files

| Section  | Upload                                                              |
| -------- | ------------------------------------------------------------------- |
| Products | `products.xlsx` (4 products with prices)                            |
| FAQs     | `faqs.xlsx` (6 questions)                                           |
| Policies | `return-policy.pdf` and `shipping-policy.pdf` (select both at once) |

`mitti-and-co-catalogue.pdf` has the same products, FAQs and a returns summary in one PDF. Use it to try a PDF upload in the Products or FAQs section instead of the spreadsheets (not both, or the AI sees everything twice).

## 3. Messages to try in the webhook simulator

| Message                              | Expected                                                 |
| ------------------------------------ | -------------------------------------------------------- |
| `blue pottery mug ka price kya hai?` | ₹699 / Rs. 699, in Hinglish                              |
| `Are the dinner plates available?`   | Out of stock, restocking in about 2 weeks                |
| `Is shipping free?`                  | Free above ₹999, otherwise ₹79                           |
| `my kulhad set arrived broken 😞`    | Ask for a photo; marked **Needs you**                    |
| `I want a refund`                    | No cash refunds, exchange or store credit; **Needs you** |
| `Do you sell glass vases?`           | Not in the facts, so **Needs you**                       |
| `Can you do 50 mugs with our logo?`  | Bulk order: invites details; **Needs you**               |
