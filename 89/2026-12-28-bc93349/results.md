# QA run: jazzjamweb#89, PR #204

Tested SHA: bc933499c77e798815309d1b48a8b04264bc8ccb
Run at: 2026-12-28T15:38:50.660Z
Driven over HTTP against the PR's Worker on 127.0.0.1:8081 and local stand-ins on 127.0.0.1:8082.

## 1.1 (AC1, H): Course purchase event puts block_chords on the account: PASS

Expected: 200; production block_chords row, live product, no end date; held

Observed: webhook 200 {"received":true}; rows [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 1.2+1.3 (AC1, H): Subscription purchase stores all_access with its end date; RENEWAL moves it: PASS

Expected: all_access row with the period end; after renewal the new end

Observed: INITIAL_PURCHASE 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:03.889Z"}]; period end 2027-01-27T15:38:03.889Z
Observed: RENEWAL 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-02-26T15:38:03.896Z"}]; new period end 2027-02-26T15:38:03.896Z

## 1.4 (AC1, E): The same event delivered twice: PASS

Expected: both 200; rows identical

Observed: first 200, second 200; rows after first [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:03.926Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; after second [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:03.926Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]

## 1.5 (AC1, N): Webhook without the right shared secret: PASS

Expected: 401, 401, 503; RevenueCat not asked; no row

Observed: wrong secret 401 {"error":"unauthorized"}; near-miss secret 401; no header 401; empty header 401; secret unset on the Worker 503 {"error":"unavailable"}; unset + empty header 503; RevenueCat calls 0; rows []

## 1.6 (AC1, N): An event's own claims grant nothing: PASS

Expected: 200; no row

Observed: webhook 200; rows []; check all_access {"held":false,"unavailable":false,"signedIn":true,"ms":2}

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

Observed: RevenueCat 503 -> 500 {"error":"failed"}; not JSON -> 500; 200 with an empty object -> 500; Supabase Data API 503 -> 500; SUPABASE_SECRET_KEY unset -> 500; live RevenueCat key unset -> 500; RevenueCat never answering -> 500 after 20004 ms; rows throughout [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; retry after recovery 200, holds ["all_access","block_chords"]

## 1.11 (AC1, E): A sandbox purchase stays in sandbox: PASS

Expected: only a sandbox row; prod Worker says not held

Observed: SANDBOX event 200; rows [{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-01-27T15:38:24.087Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]; PRODUCTION event 200; rows [{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-01-27T15:38:24.087Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]; prod Worker: block_chords {"held":false,"unavailable":false,"signedIn":true,"ms":6}, all_access {"held":false,"unavailable":false,"signedIn":true,"ms":3}; sandbox Worker: block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":6}

## 1.12 (AC1, E): A sandbox purchase that ends later does not hide the live one: PASS

Expected: production row from the live product and date; sandbox row from the sandbox one

Observed: RevenueCat names the sandbox products on both entitlements. PRODUCTION event 200, SANDBOX event 200; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-07T15:38:24.139Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null},{"env":"sandbox","entitlement_id":"all_access","product_id":"pri_01mapfst0t5kbhgs83gshc9dhr","expires_at":"2027-10-24T15:38:24.139Z"},{"env":"sandbox","entitlement_id":"block_chords","product_id":"pri_01mapge5vd8pvm93nz55mc3pbf","expires_at":null}]

## 1.13 (AC1, E): Events that name the student only as an alias or a transfer target: PASS

Expected: the student's rows are synced

Observed: alias event 200: holds ["block_chords"]; TRANSFER 200: holds ["all_access"]

## 2.1 (AC2, H): Course and subscription are two rows: PASS

Expected: two rows; each check true

Observed: rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:24.206Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":3}; all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 2.2 (AC2, E): One does not imply the other: PASS

Expected: each check true only for what was bought

Observed: {"subscriber":{"all_access":true,"block_chords":false},"courseBuyer":{"all_access":false,"block_chords":true}}

## 2.3 (AC2, E): Refunding one leaves the other: PASS

Expected: only the refunded one's row goes

Observed: subscription refunded (200): holds ["block_chords"]; course refunded (200): holds ["all_access"]

## 3.1 (AC3, H): Course refund removes block_chords: PASS

Expected: row gone; not held

Observed: before {"held":true,"unavailable":false,"signedIn":true,"ms":3}; CANCELLATION 200; rows []; after {"held":false,"unavailable":false,"signedIn":true,"ms":3}. Rests on RevenueCat dropping a refunded one-time purchase, which only a real refund can confirm.

## 3.2 (AC3, H): Subscription refund removes all_access: PASS

Expected: row gone; not held

Observed: CANCELLATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":2}

## 3.3 (AC3, E): refunded_at set while the end date is still ahead: PASS

Expected: not held

Observed: CANCELLATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":3}

## 3.4 (AC3, H): EXPIRATION of a cancelled subscription: PASS

Expected: row gone; not held

Observed: EXPIRATION 200; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":4}; with the entitlement no longer listed: rows []

## 3.5 (AC3, E): Period ends with no event; RevenueCat shows it cancelled: PASS

Expected: not held; row removed by the check

Observed: cancelled but still inside the period: {"held":true,"unavailable":false,"signedIn":true,"ms":4}; after the end date with no event: {"held":false,"unavailable":false,"signedIn":true,"ms":18}, RevenueCat asked 1x, rows []

## 3.6 (AC3, E): Billing issue, without and with a grace period: PASS

Expected: (a) not held; (b) held until the grace period ends

Observed: (a) BILLING_ISSUE 200, rows [], check {"held":false,"unavailable":false,"signedIn":true,"ms":3}; (b) BILLING_ISSUE 200, rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2026-12-30T15:38:27.644Z"}], grace ends 2026-12-30T15:38:27.644Z, check {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 3.7 (AC3, E): An older answer stored late: PASS

Expected: dropped; still not held

Observed: refund stored (200): rows []; older "still held" answer arrives (200): Worker log {"message":"entitlements_synced","appUserId":"7deeb22e-aab7-4bf9-8351-5ea46f41e105","environment":"production","outcome":"stale","held":["all_access"]}; rows []; check {"held":false,"unavailable":false,"signedIn":true,"ms":4}

## 3.8 (AC3, E): A sandbox subscription does not keep an ended live one: PASS

Expected: no production row; sandbox row stays

Observed: before ["production/all_access","sandbox/all_access"]; live one refunded, PRODUCTION CANCELLATION 200; rows ["sandbox/all_access/pri_01mapfst0t5kbhgs83gshc9dhr"]; prod Worker check {"held":false,"unavailable":false,"signedIn":true,"ms":7}

## 3.9 (AC3, E): Refunded, then bought again: PASS

Expected: held again

Observed: after the refund: rows []; bought again (200, refunded_at older than purchase_date): rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:27.788Z"}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 3.10 (AC3, N): A sandbox refund does not remove live access: PASS

Expected: production rows untouched

Observed: SANDBOX CANCELLATION 200; production rows before ["all_access","block_chords"], after ["all_access","block_chords"]; sandbox rows after []

## 4.1 (AC4, H): Missed webhook, email-and-password sign-in: PASS

Expected: signed in; rows present; held

Observed: no event sent; rows before sign-in []; sign-in 303 -> /account/ in 11 ms; RevenueCat asked 1x with the live key; rows [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2027-01-27T15:38:27.858Z"},{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; checks {"held":true,"unavailable":false,"signedIn":true,"ms":9} {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## 4.2 (AC4, H): Missed webhook, Google sign-in: PASS

Expected: rows present after the callback

Observed: /auth/google 302; provider 302; rows before the callback []; /auth/callback 303 -> /account/; signed in true; rows [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; check {"held":true,"unavailable":false,"signedIn":true,"ms":7}

## 4.3 (AC4, H): Missed webhook, sign-in from an emailed link: PASS

Expected: rows present

Observed: forgot-password 303; opening the link 200 (rows still []); pressing its button 303 -> /account/reset-password/; signed in true; rows ["all_access"]

## 4.4 (AC4, E): A refund whose event was missed is caught at sign-in: PASS

Expected: the stale row goes

Observed: before ["all_access","block_chords"]; course refunded with no event; signed out and in (303); holds ["all_access"]

## 4.5 (AC4, N): RevenueCat down or hanging at sign-in: PASS

Expected: sign-in succeeds, about 3 s at most; rows unchanged

Observed: RevenueCat 503: sign-in 303 -> /account/, signed in true, 3 ms; never answering: 303, signed in true, 3014 ms; not JSON: 303, signed in true; rows unchanged [{"env":"production","entitlement_id":"block_chords","product_id":"pri_01mapjdfbhmw8htjkpx5pptttq","expires_at":null}]; errors logged 3; check afterwards {"held":true,"unavailable":false,"signedIn":true,"ms":5}

## 4.6 (AC4, N): SUPABASE_SECRET_KEY unset at sign-in: PASS

Expected: sign-in succeeds; nothing stored; error logged

Observed: secret key unset: sign-in 303, signed in true; rows []; log {"message":"entitlements_sign_in_sync_failed","error":"Error: SUPABASE_URL or SUPABASE_SECRET_KEY is not set"}; RevenueCat key unset: sign-in 303, signed in true, RevenueCat asked 0x

## 4.7 (AC4, E): Sign-in on a sandbox Worker: PASS

Expected: sandbox key; only sandbox rows

Observed: sign-in 303; RevenueCat asked with the sandbox key; rows ["sandbox/all_access/pri_01mapfst0t5kbhgs83gshc9dhr","sandbox/block_chords/pri_01mapge5vd8pvm93nz55mc3pbf"]; sandbox Worker check {"held":true,"unavailable":false,"signedIn":true,"ms":5}; prod Worker check {"held":false,"unavailable":false,"signedIn":true,"ms":6}

## 4.8 (AC4, E): Renewing a session or a wrong password is not a sign-in: PASS

Expected: RevenueCat not asked

Observed: session renewed from the refresh token: {"signedIn":true,"user":{"email":"qa-renew-34@example.com"}}, new access cookie true, RevenueCat asked 0x; wrong password: 303 -> /account/sign-in/?error=invalid_credentials, signed in false, RevenueCat asked 0x

## 5.1-5.4 (AC5, H/N): The check answers for the signed-in account, and nobody else: PASS

Expected: holder true; other student false; signed out false; unknown entitlement false

Observed: {"holderCourse":{"held":true,"unavailable":false,"signedIn":true,"ms":6},"holderSub":{"held":true,"unavailable":false,"signedIn":true,"ms":5},"otherCourse":{"held":false,"unavailable":false,"signedIn":true,"ms":5},"otherSub":{"held":false,"unavailable":false,"signedIn":true,"ms":5},"signedOut":{"held":false,"unavailable":false,"signedIn":false,"ms":0},"unknown":{"held":false,"unavailable":false,"signedIn":true,"ms":4},"empty":{"held":false,"unavailable":false,"signedIn":true,"ms":5},"injection":{"held":false,"unavailable":false,"signedIn":true,"ms":6}}; RevenueCat asked 0x

## 5.5+5.6 (AC5, H): Inside the period the check only reads; just past it, a renewal is found: PASS

Expected: true without asking RevenueCat; true after asking, date moved

Observed: inside the period {"held":true,"unavailable":false,"signedIn":true,"ms":6}, RevenueCat asked 0x; just past the end with the renewal at RevenueCat {"held":true,"unavailable":false,"signedIn":true,"ms":14}, asked 1x, row now ends 2027-01-27T15:38:34.336Z (new period end 2027-01-27T15:38:34.336Z); next check {"held":true,"unavailable":false,"signedIn":true,"ms":6}, asked 0x more

## 5.7 (AC5, E): RevenueCat has not heard of the renewal yet: PASS

Expected: held within the hour; not held after it, row removed

Observed: a few seconds past the end, RevenueCat still showing the old date: {"held":true,"unavailable":false,"signedIn":true,"ms":14}, asked 1x, row ends 2026-12-28T16:38:36.878Z (period end 2026-12-28T15:38:36.878Z); BILLING_ISSUE event inside the hour (200): {"held":false,"unavailable":false,"signedIn":true,"ms":6}, rows []; RevenueCat's end date 61 min ago: {"held":false,"unavailable":false,"signedIn":true,"ms":18}, rows []; 59 min ago: {"held":true,"unavailable":false,"signedIn":true,"ms":16}, row ends 2026-12-28T15:39:43.516Z

## 5.8 (AC5, N): Past the end date and RevenueCat cannot be asked: PASS

Expected: held false, unavailable true, about 3 s at most; row unchanged

Observed: RevenueCat 503 {"held":false,"unavailable":true,"signedIn":true,"ms":5}; never answering {"held":false,"unavailable":true,"signedIn":true,"ms":3019}; not JSON {"held":false,"unavailable":true,"signedIn":true,"ms":5}; secret key unset {"held":false,"unavailable":true,"signedIn":true,"ms":6}; row unchanged [{"env":"production","entitlement_id":"all_access","product_id":"pri_01mapjmmrdc7cfbqxadj07pb45","expires_at":"2026-12-28T15:38:46.057Z"}]; RevenueCat back with the renewal {"held":true,"unavailable":false,"signedIn":true,"ms":8}

## 5.9 (AC5, N): Supabase's Data API cannot be asked: PASS

Expected: held false, unavailable true

Observed: up {"held":true,"unavailable":false,"signedIn":true,"ms":4}; Data API 503 {"held":false,"unavailable":true,"signedIn":true,"ms":1}; answering an object, not a list {"held":false,"unavailable":true,"signedIn":true,"ms":4}; back up {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 5.10 (AC5, E): Each environment's Worker reads only its own rows: PASS

Expected: not held across environments

Observed: rows ["production/all_access","sandbox/block_chords"]; {"prod":{"block_chords":false,"all_access":true},"sandbox":{"block_chords":true,"all_access":false}}

## 5.11 (AC5, N): A student's own token straight at the Data API: PASS

Expected: own rows only; every write, the RPC and the sync table refused; a visitor refused

Observed: holder reads own: 200, 2 rows, all theirs true; another student reads all: 200 []; filters on the holder's id: 200 []; insert 403 permission denied for table entitlements; update 403 permission denied for table entitlements; delete 403 permission denied for table entitlements; sync_entitlements as a student 403 permission denied for function sync_entitlements; as a visitor 403 permission denied for function sync_entitlements; entitlement_syncs 403 permission denied for table entitlement_syncs; visitor read 403 permission denied for table entitlements; holder still holds ["all_access","block_chords"]; the other student's rows [], check {"held":false,"unavailable":false,"signedIn":true,"ms":4}

## 5.12 (AC5, E): Deleting the account deletes its entitlements: PASS

Expected: rows gone

Observed: rows before 1; after deleting the account: entitlements 0, sync rows 0

## X1 (AC4, obs): First purchase while signed in, event lost, no sign-in since: PASS

Expected: observation only (PR's stated limit): not held until the next sign-in

Observed: still on the session they bought in: {"held":false,"unavailable":false,"signedIn":true,"ms":4}, RevenueCat asked 1x; after signing out and in: {"held":true,"unavailable":false,"signedIn":true,"ms":5}

## 1.14 (AC1/AC3/AC5, N): A verified event naming a holder's id in UPPER case, in each id field: PASS

Expected: 200 each; rows and last-sync time unchanged; RevenueCat not asked; both checks still held

Observed: app_user_id: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":4}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}
Observed: original_app_user_id: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":4}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":5}
Observed: aliases: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":5}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}
Observed: transferred_from: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":6}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}
Observed: transferred_to: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":4}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}
Observed: every id field at once: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":4}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}
Observed: app_user_id, SANDBOX event: 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":5}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":7}
Observed: app_user_id, default event shape (id in app_user_id, original_app_user_id and aliases): 200 {"received":true}; rows ["production/all_access","production/block_chords"] unchanged (rows and last-sync time identical); RevenueCat asked 0x; checks block_chords {"held":true,"unavailable":false,"signedIn":true,"ms":5}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":4}

## 1.15 (AC1, N): An upper-case customer's own purchases do not land on the student: PASS

Expected: 200; no row for the student; RevenueCat not asked; not held

Observed: purchase events about the upper-case customer (who holds both at RevenueCat): app_user_id 200, original_app_user_id 200, aliases 200, transferred_from 200, transferred_to 200; the student's rows []; RevenueCat asked 0x; checks {"block_chords":{"held":false,"unavailable":false,"signedIn":true,"ms":4},"all_access":{"held":false,"unavailable":false,"signedIn":true,"ms":4}}

## 1.16 (AC1/AC3, H): The exact lower-case id still syncs: purchase stored, refund and expiry removed: PASS

Expected: rows stored for the lower-case id in every id field; an event naming both cases asks only about the lower-case one; refund and expiry remove the rows

Observed: lower-case id named in app_user_id 200 holds ["all_access","block_chords"]; original_app_user_id 200 holds ["all_access","block_chords"]; aliases 200 holds ["all_access","block_chords"]; transferred_from 200 holds ["all_access","block_chords"]; transferred_to 200 holds ["all_access","block_chords"]
Observed: holder of both: upper-case EXPIRATION 200, still holds ["all_access","block_chords"]; course refunded, CANCELLATION naming the upper-case id and the lower-case one 200, RevenueCat asked about ["the lower-case id"], rows ["all_access"], block_chords {"held":false,"unavailable":false,"signedIn":true,"ms":4}, all_access {"held":true,"unavailable":false,"signedIn":true,"ms":5}; lower-case EXPIRATION 200, rows [], all_access {"held":false,"unavailable":false,"signedIn":true,"ms":5}

## 1.17 (AC1/AC3/AC5, N): A verified event naming a holder's id in mixed case: PASS

Expected: 200 each; rows and last-sync time unchanged; RevenueCat not asked; both checks still held

Observed: one letter in capitals, app_user_id: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true
Observed: every other letter in capitals, app_user_id: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true
Observed: last group in capitals, original_app_user_id: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true
Observed: one letter in capitals, aliases: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true
Observed: every other letter in capitals, transferred_from: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true
Observed: one letter in capitals, transferred_to: 200; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks block_chords held true, all_access held true

## 3.11 (AC3, N): A refund or expiry event without the right secret removes nothing: PASS

Expected: 401 each; rows unchanged; RevenueCat not asked; still held; the same event with the secret then removes them

Observed: wrong secret 401; no header 401; secret one character short 401; secret unset on the Worker 503; rows unchanged ["all_access","block_chords"]; RevenueCat asked 0x; checks {"block_chords":{"held":true,"unavailable":false,"signedIn":true,"ms":5},"all_access":{"held":true,"unavailable":false,"signedIn":true,"ms":4}}; the same event with the secret 200, rows []

## 3.12 (AC3, E): The purchase event delivered again after the refund: PASS

Expected: 200; rows stay removed; not held

Observed: purchase 200, holds ["all_access","block_chords"]; refund of both 200, rows []; purchase event again 200, 200; an older RENEWAL late 200; rows []; checks {"block_chords":{"held":false,"unavailable":false,"signedIn":true,"ms":5},"all_access":{"held":false,"unavailable":false,"signedIn":true,"ms":6}}

## 5.3b (AC5, N): An access token that no longer works: PASS

Expected: held false, unavailable false

Observed: valid session {"held":true,"unavailable":false,"signedIn":true,"ms":5}; the same cookie once the token is dead {"held":false,"unavailable":false,"signedIn":false,"ms":0}; a made-up token {"held":false,"unavailable":false,"signedIn":false,"ms":0}
