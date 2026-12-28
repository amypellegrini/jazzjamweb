# QA run: jazzjamweb#89, PR #204

Tested SHA: aec0dd085a23bc51c4618ac83f0355a35a56c0c0
Run at: 2026-12-28T01:51:42.398Z
Driven over HTTP against the PR's Worker on 127.0.0.1:8081 and local stand-ins on 127.0.0.1:8082.

## 1.1 (AC1, H): Course purchase event puts block_chords on the account: PASS

Expected: 200; production block_chords row, live product, no end date; held

Observed: webhook 200 {"received":true}; rows [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":7}

## 1.2+1.3 (AC1, H): Subscription purchase stores all_access with its end date; RENEWAL moves it: PASS

Expected: all_access row with the period end; after renewal the new end

Observed: INITIAL_PURCHASE 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:50:53.139Z"}]; period end 2027-01-27T01:50:53.139Z
Observed: RENEWAL 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-02-26T01:50:53.155Z"}]; new period end 2027-02-26T01:50:53.155Z

## 1.4 (AC1, E): The same event delivered twice: PASS

Expected: both 200; rows identical

Observed: first 200, second 200; rows after first [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:50:53.202Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; after second [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:50:53.202Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]

## 1.5 (AC1, N): Webhook without the right shared secret: PASS

Expected: 401, 401, 503; RevenueCat not asked; no row

Observed: wrong secret 401 {"error":"unauthorized"}; near-miss secret 401; no header 401; empty header 401; secret unset on the Worker 503 {"error":"unavailable"}; unset + empty header 503; RevenueCat calls 0; rows []

## 1.6 (AC1, N): An event's own claims grant nothing: PASS

Expected: 200; no row

Observed: webhook 200; rows []; check all_access {"held":false,"unavailable":false,"signedIn":true,"ms":6}

## 1.7 (AC1, E): Events about nobody on jazzjam.app: PASS

Expected: 200; RevenueCat not asked; no row

Observed: anonymous 200; other app's id 200; TEST 200; RevenueCat calls 0; rows before/after 4/4

## 1.8 (AC1, E): Event about a UUID with no account: PASS

Expected: 200; nothing stored

Observed: webhook 200; rows for it 0; sync rows for it 0; Worker log {"message":"entitlements_synced","appUserId":"0f0f0f0f-aaaa-4bbb-8ccc-121212121212","environment":"production","outcome":"unknown_user","held":["block_chords"]}

## 1.9 (AC1, N): Malformed webhook requests: PASS

Expected: 405; 400; 400

Observed: GET 405 (allow: POST); not JSON 400; no event type 400; array body 400

## 1.10 (AC1, N): RevenueCat or Supabase cannot be asked during an event: PASS

Expected: 500 each; rows unchanged; 200 and the row once recovered

Observed: RevenueCat 503 -> 500 {"error":"failed"}; not JSON -> 500; 200 with an empty object -> 500; Supabase Data API 503 -> 500; SUPABASE_SECRET_KEY unset -> 500; live RevenueCat key unset -> 500; RevenueCat never answering -> 500 after 20025 ms; rows throughout [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; retry after recovery 200, holds ["all_access","block_chords"]

## 1.11 (AC1, E): A sandbox purchase stays in sandbox: PASS

Expected: only a sandbox row; prod Worker says not held

Observed: SANDBOX event 200; rows [{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-01-27T01:51:13.546Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]; PRODUCTION event 200; rows [{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-01-27T01:51:13.546Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]; prod Worker: block_chords {"held":false,"unavailable":false,"signedIn":true,"ms":10}, all_access {"held":false,"unavailable":false,"signedIn":true,"ms":5}; sandbox Worker: block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 1.12 (AC1, E): A sandbox purchase that ends later does not hide the live one: PASS

Expected: production row from the live product and date; sandbox row from the sandbox one

Observed: RevenueCat names the sandbox products on both entitlements. PRODUCTION event 200, SANDBOX event 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-07T01:51:13.625Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null},{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-10-24T01:51:13.625Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]

## 1.13 (AC1, E): Events that name the student only as an alias or a transfer target: PASS

Expected: the student's rows are synced

Observed: alias event 200: holds ["block_chords"]; TRANSFER 200: holds ["all_access"]

## 2.1 (AC2, H): Course and subscription are two rows: PASS

Expected: two rows; each check true

Observed: rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:51:13.762Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":6}; all_access {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## 2.2 (AC2, E): One does not imply the other: PASS

Expected: each check true only for what was bought

Observed: {"subscriber":{"all_access":true,"block_chords":false},"courseBuyer":{"all_access":false,"block_chords":true}}

## 2.3 (AC2, E): Refunding one leaves the other: PASS

Expected: only the refunded one's row goes

Observed: subscription refunded (200): holds ["block_chords"]; course refunded (200): holds ["all_access"]

## 3.1 (AC3, H): Course refund removes block_chords: PASS

Expected: row gone; not held

Observed: before {"held":true,"unavailable":false,"signedIn":true,"ms":6}; CANCELLATION 200; rows []; after {"held":false,"unavailable":false,"signedIn":true,"ms":8}. Rests on RevenueCat dropping a refunded one-time purchase, which only a real refund can confirm.

## 3.2 (AC3, H): Subscription refund removes all_access: PASS

Expected: row gone; not held

Observed: CANCELLATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":9}

## 3.3 (AC3, E): refunded_at set while the end date is still ahead: PASS

Expected: not held

Observed: CANCELLATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":8}

## 3.4 (AC3, H): EXPIRATION of a cancelled subscription: PASS

Expected: row gone; not held

Observed: EXPIRATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":8}; with the entitlement no longer listed: rows []

## 3.5 (AC3, E): Period ends with no event; RevenueCat shows it cancelled: PASS

Expected: not held; row removed by the check

Observed: cancelled but still inside the period: {"held":true,"unavailable":false,"signedIn":true,"ms":8}; after the end date with no event: {"held":false,"unavailable":false,"signedIn":true,"ms":22}, RevenueCat asked 1x, rows []

## 3.6 (AC3, E): Billing issue, without and with a grace period: PASS

Expected: (a) not held; (b) held until the grace period ends

Observed: (a) BILLING_ISSUE 200, rows [], check {"held":false,"unavailable":false,"signedIn":true,"ms":7}; (b) BILLING_ISSUE 200, rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2026-12-30T01:51:18.227Z"}], grace ends 2026-12-30T01:51:18.227Z, check {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## 3.7 (AC3, E): An older answer stored late: PASS

Expected: dropped; still not held

Observed: refund stored (200): rows []; older "still held" answer arrives (200): Worker log {"message":"entitlements_synced","appUserId":"14a39a21-87ca-49cc-94aa-d2ef703596f3","environment":"production","outcome":"stale","held":["all_access"]}; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":7}

## 3.8 (AC3, E): A sandbox subscription does not keep an ended live one: PASS

Expected: no production row; sandbox row stays

Observed: before ["production/all_access","sandbox/all_access"]; live one refunded, PRODUCTION CANCELLATION 200; rows ["sandbox/all_access/pri_01mapfst0t5kbhgs83gshc9dhr"]; prod Worker check {"held":false,"unavailable":false,"signedIn":true,"ms":9}

## 3.9 (AC3, E): Refunded, then bought again: PASS

Expected: held again

Observed: after the refund: rows []; bought again (200, refunded_at older than purchase_date): rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:51:18.509Z"}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## 3.10 (AC3, N): A sandbox refund does not remove live access: PASS

Expected: production rows untouched

Observed: SANDBOX CANCELLATION 200; production rows before ["all_access","block_chords"], after ["all_access","block_chords"]; sandbox rows after []

## 4.1 (AC4, H): Missed webhook, email-and-password sign-in: PASS

Expected: signed in; rows present; held

Observed: no event sent; rows before sign-in []; sign-in 303 -> /account/ in 14 ms; RevenueCat asked 1x with the live key; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T01:51:18.651Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; checks {"held":true,"unavailable":false,"signedIn":true,"ms":13} {"held":true,"unavailable":false,"signedIn":true,"ms":10}

## 4.2 (AC4, H): Missed webhook, Google sign-in: PASS

Expected: rows present after the callback

Observed: /auth/google 302; provider 302; rows before the callback []; /auth/callback 303 -> /account/; signed in true; rows [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":12}

## 4.3 (AC4, H): Missed webhook, sign-in from an emailed link: PASS

Expected: rows present

Observed: forgot-password 303; opening the link 200 (rows still []); pressing its button 303 -> /account/reset-password/; signed in true; rows ["all_access"]

## 4.4 (AC4, E): A refund whose event was missed is caught at sign-in: PASS

Expected: the stale row goes

Observed: before ["all_access","block_chords"]; course refunded with no event; signed out and in (303); holds ["all_access"]

## 4.5 (AC4, N): RevenueCat down or hanging at sign-in: PASS

Expected: sign-in succeeds, about 3 s at most; rows unchanged

Observed: RevenueCat 503: sign-in 303 -> /account/, signed in true, 4 ms; never answering: 303, signed in true, 3008 ms; not JSON: 303, signed in true; rows unchanged [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; errors logged 3; check afterwards {"held":true,"unavailable":false,"signedIn":true,"ms":12}

## 4.6 (AC4, N): SUPABASE_SECRET_KEY unset at sign-in: PASS

Expected: sign-in succeeds; nothing stored; error logged

Observed: secret key unset: sign-in 303, signed in true; rows []; log {"message":"entitlements_sign_in_sync_failed","error":"Error: SUPABASE_URL or SUPABASE_SECRET_KEY is not set"}; RevenueCat key unset: sign-in 303, signed in true, RevenueCat asked 0x

## 4.7 (AC4, E): Sign-in on a sandbox Worker: PASS

Expected: sandbox key; only sandbox rows

Observed: sign-in 303; RevenueCat asked with the sandbox key; rows ["sandbox/all_access/pri_01mapfst0t5kbhgs83gshc9dhr","sandbox/block_chords/pri_01mapge5vd8pvm93nz55mc3pbf"]; sandbox Worker check {"held":true,"unavailable":false,"signedIn":true,"ms":21}; prod Worker check {"held":false,"unavailable":false,"signedIn":true,"ms":10}

## 4.8 (AC4, E): Renewing a session or a wrong password is not a sign-in: PASS

Expected: RevenueCat not asked

Observed: session renewed from the refresh token: {"signedIn":true,"user":{"email":"qa-renew-34@example.com"}}, new access cookie true, RevenueCat asked 0x; wrong password: 303 -> /account/sign-in/?error=invalid_credentials, signed in false, RevenueCat asked 0x

## 5.1-5.4 (AC5, H/N): The check answers for the signed-in account, and nobody else: PASS

Expected: holder true; other student false; signed out false; unknown entitlement false

Observed: {"holderCourse":{"held":true,"unavailable":false,"signedIn":true,"ms":27},"holderSub":{"held":true,"unavailable":false,"signedIn":true,"ms":10},"otherCourse":{"held":false,"unavailable":false,"signedIn":true,"ms":7},"otherSub":{"held":false,"unavailable":false,"signedIn":true,"ms":24},"signedOut":{"held":false,"unavailable":false,"signedIn":false,"ms":0},"unknown":{"held":false,"unavailable":false,"signedIn":true,"ms":9},"empty":{"held":false,"unavailable":false,"signedIn":true,"ms":19},"injection":{"held":false,"unavailable":false,"signedIn":true,"ms":10}}; RevenueCat asked 0x

## 5.5+5.6 (AC5, H): Inside the period the check only reads; just past it, a renewal is found: PASS

Expected: true without asking RevenueCat; true after asking, date moved

Observed: inside the period {"held":true,"unavailable":false,"signedIn":true,"ms":10}, RevenueCat asked 0x; just past the end with the renewal at RevenueCat {"held":true,"unavailable":false,"signedIn":true,"ms":23}, asked 1x, row now ends 2027-01-27T01:51:25.572Z (new period end 2027-01-27T01:51:25.572Z); next check {"held":true,"unavailable":false,"signedIn":true,"ms":18}, asked 0x more

## 5.7 (AC5, E): RevenueCat has not heard of the renewal yet: PASS

Expected: held within the hour; not held after it, row removed

Observed: a few seconds past the end, RevenueCat still showing the old date: {"held":true,"unavailable":false,"signedIn":true,"ms":23}, asked 1x, row ends 2026-12-28T02:51:28.169Z (period end 2026-12-28T01:51:28.169Z); BILLING_ISSUE event inside the hour (200): {"held":false,"unavailable":false,"signedIn":true,"ms":9}, rows []; RevenueCat's end date 61 min ago: {"held":false,"unavailable":false,"signedIn":true,"ms":145}, rows []; 59 min ago: {"held":true,"unavailable":false,"signedIn":true,"ms":29}, row ends 2026-12-28T01:52:35.419Z

## 5.8 (AC5, N): Past the end date and RevenueCat cannot be asked: PASS

Expected: held false, unavailable true, about 3 s at most; row unchanged

Observed: RevenueCat 503 {"held":false,"unavailable":true,"signedIn":true,"ms":14}; never answering {"held":false,"unavailable":true,"signedIn":true,"ms":3047}; not JSON {"held":false,"unavailable":true,"signedIn":true,"ms":12}; secret key unset {"held":false,"unavailable":true,"signedIn":true,"ms":11}; row unchanged [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2026-12-28T01:51:38.109Z"}]; RevenueCat back with the renewal {"held":true,"unavailable":false,"signedIn":true,"ms":22}

## 5.9 (AC5, N): Supabase's Data API cannot be asked: PASS

Expected: held false, unavailable true

Observed: up {"held":true,"unavailable":false,"signedIn":true,"ms":14}; Data API 503 {"held":false,"unavailable":true,"signedIn":true,"ms":1}; answering an object, not a list {"held":false,"unavailable":true,"signedIn":true,"ms":13}; back up {"held":true,"unavailable":false,"signedIn":true,"ms":19}

## 5.10 (AC5, E): Each environment's Worker reads only its own rows: PASS

Expected: not held across environments

Observed: rows ["production/all_access","sandbox/block_chords"]; {"prod":{"block_chords":false,"all_access":true},"sandbox":{"block_chords":true,"all_access":false}}

## 5.11 (AC5, N): A student's own token straight at the Data API: PASS

Expected: own rows only; every write, the RPC and the sync table refused; a visitor refused

Observed: holder reads own: 200, 2 rows, all theirs true; another student reads all: 200 []; filters on the holder's id: 200 []; insert 403 permission denied for table entitlements; update 403 permission denied for table entitlements; delete 403 permission denied for table entitlements; sync_entitlements as a student 403 permission denied for function sync_entitlements; as a visitor 403 permission denied for function sync_entitlements; entitlement_syncs 403 permission denied for table entitlement_syncs; visitor read 403 permission denied for table entitlements; holder still holds ["all_access","block_chords"]; the other student's rows [], check {"held":false,"unavailable":false,"signedIn":true,"ms":7}

## 5.12 (AC5, E): Deleting the account deletes its entitlements: PASS

Expected: rows gone

Observed: rows before 1; after deleting the account: entitlements 0, sync rows 0

## X1 (AC4, obs): First purchase while signed in, event lost, no sign-in since: PASS

Expected: observation only (PR's stated limit): not held until the next sign-in

Observed: still on the session they bought in: {"held":false,"unavailable":false,"signedIn":true,"ms":10}, RevenueCat asked 1x; after signing out and in: {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## X2 (AC3, obs): Event about a customer whose id is the student's in capitals: PASS

Expected: observation only: what happens to the student's rows

Observed: before ["all_access","block_chords"]; event about the upper-case id 200; RevenueCat asked about the upper-case customer; the student's rows after []
Observed: STUDENT'S ROWS REPLACED by the other customer's answer

## 5.3b (AC5, N): An access token that no longer works: PASS

Expected: held false, unavailable false

Observed: valid session {"held":true,"unavailable":false,"signedIn":true,"ms":15}; the same cookie once the token is dead {"held":false,"unavailable":false,"signedIn":false,"ms":0}; a made-up token {"held":false,"unavailable":false,"signedIn":false,"ms":0}
