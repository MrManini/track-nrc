# track-nrc

Watches a list of NRC course codes on Uninorte's course lookup and sends a
push notification (via [ntfy.sh](https://ntfy.sh)) whenever "Cupos
Disponibles Totales" changes, up or down.

## How it works

The site's captcha turns out to just set a hidden `valida=OK` field once
you've solved it. So instead of driving a real browser, this script:

1. POSTs directly to `resultado_nrc1.php` for each NRC you're tracking.
2. Parses the seat count out of the returned HTML.
3. Compares it to the last known value (stored in `state.json`).
4. Sends a notification on any change.
5. Repeats on a timer.


## Setup

```bash
npm install
cp .env.example .env
```

### Getting NTFY_TOPIC

Pick any string (e.g. `kevin-nrc-alerts-8f2a`) and put it in `.env` as
`NTFY_TOPIC`. Anyone who knows the exact topic name can subscribe to it
too (ntfy's free tier has no auth), so make it non-guessable rather than
something like `kevin-nrc`. Subscribe to it in the ntfy mobile app, or at
`https://ntfy.sh/<your-topic>` in a browser, to receive alerts.

### NRC_LIST, PERIODO_CODE, PERIODO_NAME

Fill in the NRCs you want tracked, and the `datos_periodo` /
`nom_periodo` values from the request you captured (these will need
updating once a new semester starts).

## Running

```bash
node index.js
```

For always-on tracking on your VPS, run it as a systemd service instead
of a plain foreground process:

```bash
sudo mkdir -p /opt/track-nrc
sudo cp -r . /opt/track-nrc
sudo cp track-nrc.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now track-nrc
sudo journalctl -u track-nrc -f   # logs
```

## Notes

- The script waits 2 seconds between NRCs in each check cycle to avoid
  hammering the server — feel free to widen `CHECK_INTERVAL_MINUTES` if
  you'd rather check less often.
- `state.json` is created automatically and holds the last known seat
  count per NRC. Delete it if you want to reset the baseline.
- This only works for public, unauthenticated lookups — it's the same
  data you can already see by searching manually, just automated.
