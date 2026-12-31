S=<scratch>; W=$S/wr/node_modules/.bin/wrangler
export WRANGLER_SEND_METRICS=false CI=1 HOME=$S/home; mkdir -p $HOME
V="--var SUPABASE_URL:http://127.0.0.1:8094 --var SUPABASE_ANON_KEY:fake-anon-key"
G="--var SUPABASE_SECRET_KEY:sb_secret_fake --var REVENUECAT_API_KEY_LIVE:pdl_FakePublicKey"
cd $S/drv; setsid node fake.mjs > $S/fake.log 2>&1 & echo $! >> $S/pids
cd $S/pr; setsid $W dev --port 8090 --ip 127.0.0.1 --inspector-port 9330 $V > $S/w-pr.log 2>&1 & echo $! >> $S/pids
cd $S/main; setsid $W dev --port 8091 --ip 127.0.0.1 --inspector-port 9331 $V > $S/w-main.log 2>&1 & echo $! >> $S/pids
cd $S/drv; setsid $W dev --port 8092 --ip 127.0.0.1 --inspector-port 9332 $V $G --var "REVENUECAT_WEBHOOK_SECRET:Bearer webhook-secret" > $S/w-gate.log 2>&1 & echo $! >> $S/pids
