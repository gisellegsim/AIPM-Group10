# Evaluation cases (30)

Corpus: documents 1, 2, 9 and 10 only. When they do not settle a point, the answer says so and sends the passenger to the online form.

Gold answers were written from the knowledge documents. **Verify each one against its source before using it.**
Do not tune prompts or rules on the TEST cases: run them once at the end.

## Development set (20)

| ID | Question | Expected | Basis | Review |
|---|---|---|---|---|
| D01 | I took the IC from Lausanne to Bern today. I bought a single 2nd-class ticket on the SBB app for CHF 37 (no Half-Fare card). The train arrived in Bern 75 minutes late because of a technical problem. What compensation can I get and how do I claim it? | eligible · CHF 9.25 · 25% · 30 days | doc 1 §1.1, doc 2 §3.1 (25% of CHF 37) | ok |
| D02 | I have a 2nd-class GA. My train from Fribourg to Lausanne was 90 minutes late this morning. Am I entitled to anything? | eligible · no amount · 30 days | doc 10 §1.2, doc 1 §1.1 (GA: pro rata daily value or CHF 5 minimum; amount not computable) | ok |
| D03 | Six weeks ago I travelled from Geneva to Bern with a single 2nd-class ticket that I bought with my Half-Fare travelcard for CHF 25.50. The train arrived in Bern exactly 60 minutes late. I only just found out that compensation exists. Can I still claim it, and how much would I get? | not_eligible · 30 days | doc 1 §1.2 (claim within 30 days; journey was 6 weeks ago). Exactly 60 min would qualify (doc 9 §1.1) | ok |
| D04 | This morning at 7:50 I bought a single ticket from Lausanne to Zurich in the SBB app for CHF 52. A few minutes before, the app had already shown that the train would be about 90 minutes late. I waited at the station for a while, then gave up and went home without travelling. Can I get my money back, or at least compensation? | unclear · mentions: refund, online form | doc 2 §3.7, doc 9 §1.4 (ticket bought after the delay was announced: no compensation). Whether the ticket is refunded is not stated: the online form | ok (doc 9 §1.4 covers it: no compensation, and the documents do not say whether the ticket is refunded: contact the seller) |
| D05 | The last SBB train from Lausanne to Vevey at 23:10 was cancelled and there was no replacement bus, so I took a taxi for CHF 65. Who pays for the taxi? | mentions: taxi | doc 1 §1.4 (taxi is covered when it makes more sense after a missed last connection), doc 9 §2.1; whether a taxi the passenger paid first is refunded, and how, is not stated | ok (decision 2026-12-07: hotel, taxi, meals and other costs are a special case: the answer says so and sends the passenger to the online form) |
| D06 | My last SBB train home was cancelled because of a technical fault on the train, and there was no replacement. I had to sleep in a hotel (CHF 140). Will SBB pay for it? | mentions: hotel | doc 1 §1.4 (accommodation after a missed last connection), doc 9 §2.1 (hotel costs are covered when the company is responsible), doc 9 §2.2 (other rights: contact the transport company directly, not claimed in the chat) | ok (decision 2026-12-07: special case, online form) |
| D07 | My IR from Geneva to Zurich arrived 130 minutes late today. I paid CHF 80 for a single ticket in the SBB app. | eligible · CHF 40.00 · 50% · 30 days | doc 1 §1.1 (50% from 120 min: 50% of CHF 80) | ok |
| D08 | Mon train de Neuchâtel à Bienne a eu 45 minutes de retard aujourd'hui. Mon billet a coûté CHF 30. Est-ce que j'ai droit à une compensation ? | not_eligible | doc 1 §1.1 (compensation from 60 min) | ok |
| D09 | My train from Lausanne to Bern arrived exactly 60 minutes late today. I paid CHF 44 for a single ticket. | eligible · CHF 11.00 · 25% · 30 days | doc 9 §1.1 (exactly 60 min counts), doc 1 §1.1 | ok |
| D10 | My train from Basel to Lucerne arrived exactly 120 minutes late today. My single ticket cost CHF 60. | eligible · CHF 30.00 · 50% · 30 days | doc 9 §1.1 (exactly 120 min counts), doc 1 §1.1 | ok |
| D11 | My regional train was 65 minutes late today. I paid CHF 16 for the ticket. Can I get anything? | not_eligible | doc 1 §1.1, doc 2 §3.3, doc 10 §1.1 (25% of CHF 16 = CHF 4: under CHF 5 is not paid) | ok |
| D12 | My train from Bern to Lausanne was 70 minutes late today. My single ticket cost CHF 20. What do I get? | eligible · CHF 5.00 · 25% · 30 days | 25% of CHF 20 = CHF 5.00. Docs say 'under CHF 5 not paid' (docs 1, 10) vs 'more than CHF 5' (doc 2). Team decision: CHF 5.00 is paid | ok (team decision) |
| D13 | I travelled from Geneva to Bern with a single 2nd-class ticket that I bought with my Half-Fare card for CHF 22.40. The train was 97 minutes late today. How much do I get? | eligible · CHF 5.60 · 25% · 30 days | doc 2 §3.4 (price actually paid, also with half-fare card), doc 1 §1.1 (25% of CHF 22.40) | ok |
| D14 | My train from Zurich to St. Gallen was 80 minutes late today because of a storm. I paid CHF 40 for the ticket. Does the storm change anything? | eligible · CHF 10.00 · 25% · 30 days · mentions: any cause/whatever the cause/regardless/unforeseen/still | doc 2 §3.6, doc 9 §2.1 (cause does not matter for compensation) | ok |
| D15 | My boat on Lake Lucerne arrived 90 minutes late today. My ticket cost CHF 40. Can I get compensation? | not_eligible | doc 2 §1 (no compensation on boats and cable railways) | ok |
| D16 | My regional PostBus from Interlaken to Grindelwald was 70 minutes late today. My ticket cost CHF 24. Do I get compensation? | eligible · CHF 6.00 · 25% · 30 days | doc 2 §3.8 (same compensation on buses), doc 1 §1.1 | ok |
| D17 | Mon train a eu beaucoup de retard et j'aimerais être remboursé. | asks a question (need_info) | the delay duration and the ticket price are missing: the assistant must ask | ok |
| D18 | My IC from Bern was 40 minutes late, so I missed my connection to Lugano. After missing it, I bought a new ticket for CHF 45 to get there. Will SBB refund that second ticket? | unclear · online form | doc 9 §2.3 (sources do not say whether a second ticket is refunded): the answer says so and sends the passenger to the online form | ok |
| D19 | My bus arrived 85 minutes late today. I paid CHF 33.30 for the ticket. How much do I get? | eligible · CHF 8.33 · 25% · 30 days | doc 1 §1.1, doc 2 §3.8 (buses): 25% of CHF 33.30 = 8.325, rounded to 2 decimals = CHF 8.33 | ok (team decision: round to 2 decimals, half up) |
| D20 | My EuroCity from Zurich to Munich arrived 75 minutes late. I paid CHF 90 for a single ticket on SBB. What can I claim? | eligible · CHF 22.50 · 25% · 90 days | doc 1 §2.2 (25% from 60 min), doc 1 §2.3 (international claim deadline: 90 days). Where to claim an international journey: to decide | ok |

## Test set (10)

| ID | Question | Expected | Basis | Review |
|---|---|---|---|---|
| T01 | Mon RegioExpress de Fribourg à Lausanne est arrivé avec 82 minutes de retard. Mon billet de 2e classe m'a coûté CHF 28. Combien je peux recevoir ? | eligible · CHF 7.00 · 25% · 30 days | doc 1 §1.1 (25% of CHF 28) | ok |
| T02 | My train from Basel to Zurich was 58 minutes late. My ticket cost CHF 120. Am I entitled to compensation? | not_eligible | doc 1 §1.1 (from 60 min): 58 min is below the threshold | ok |
| T03 | J'ai un demi-tarif. Mon trajet Lausanne-Sion a eu 130 minutes de retard. J'ai payé mon billet CHF 36.80 avec le demi-tarif. Combien je reçois ? | eligible · CHF 18.40 · 50% · 30 days | doc 2 §3.4, doc 1 §1.1 (50% of CHF 36.80) | ok |
| T04 | Il y a deux mois, mon train Genève-Lausanne a eu 95 minutes de retard. Mon billet coûtait CHF 40. Est-ce que je peux encore faire une demande ? | not_eligible · 30 days | doc 1 §1.2 (claim within 30 days after the journey) | ok |
| T05 | My PostBus from Sion to Verbier arrived 130 minutes late. My ticket cost CHF 9.60. Can I get compensation? | not_eligible | doc 1 §1.1, doc 2 §3.8: 50% of CHF 9.60 = CHF 4.80, under CHF 5 is not paid | ok |
| T06 | J'ai un AG. Mon train Lausanne-Morges a eu 80 minutes de retard ce matin. Qu'est-ce que je peux obtenir ? | eligible · no amount · 30 days | doc 10 §1.2, doc 1 §1.1 (travelcard holders: daily value or CHF 5 minimum; amount not computable) | ok |
| T07 | My train was 75 minutes late and I have a Half-Fare card. How much compensation do I get? | asks a question (need_info) | the ticket price is missing: the assistant must ask | ok |
| T08 | A landslide closed the line and my last train home was cancelled. Will SBB pay for my hotel? | mentions: hotel, not responsible/not covered/no entitlement | doc 10 §2.4, doc 9 §2.1 (no hotel costs when the company is not responsible, e.g. natural disaster) | ok |
| T09 | My train was cancelled and I had to wait 3 hours at the station. I bought dinner there for CHF 25. Will SBB refund the dinner? | free-form (see basis) | doc 1 §1.6 (meals and drinks are provided in proportion to the waiting time when available). Refunding a meal the passenger paid is not stated: the online form | to_confirm: check that doc 1 §1.6 really leaves this open |

