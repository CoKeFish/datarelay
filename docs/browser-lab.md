# Experimental browser profiles

Use a dedicated browser worker to compare how an authorized HTTPS source renders across network paths and regions. An empty `BROWSER_LAB` disables the experiment. It affects Chromium reads only. Direct HTML and JSON downloads keep their usual network settings.

## Run locally

Build with `npm run server:build`. Start the worker from PowerShell with an installed Chrome. Replace the example hosts with your test site and the hosts that serve its assets and APIs.

```powershell
$env:BROWSER_CHANNEL = 'chrome'
$env:BROWSER_LAB = @"
{
  "hosts": ["source.example.org", "static.example.org"],
  "profiles": [
    {"name":"co","locale":"es-CO","timezoneId":"America/Bogota","width":960,"height":720},
    {"name":"br","locale":"pt-BR","timezoneId":"America/Sao_Paulo","width":1280,"height":800}
  ]
}
"@
node build/browser.cjs
```

For IP rotation, add an `address` field to each profile with a different IPv4 address assigned to the worker. The example `"address":"192.0.2.10"` uses a documentation address. The worker rejects unassigned addresses. Without this field, the OS chooses the source address. In Docker the addresses must belong to the container. Compose passes `BROWSER_LAB` to the browser service only.

The gate binds outbound TCP sockets to the selected address. A shared NAT can map two local addresses to the same public IP. Check the remote socket address in your server logs to verify public egress. No forwarded IP header is used.

## Check a sequence

From a second shell, call the worker directly to avoid DataRelay's inspection cache. Use a controlled page that displays the observed remote address, request headers and browser settings. The worker stays on loopback by default.

```powershell
$target = [uri]::EscapeDataString('https://source.example.org/check')
1..3 | ForEach-Object {
  $result = Invoke-RestMethod "http://127.0.0.1:8090/open?url=$target"
  $result | Select-Object labProfile, html
}
```

Expect `co`, `br`, `co` on three successful opens. To use the local inspector, set `DATARELAY_BROWSER=http://127.0.0.1:8090` in the environment of `npm run dev` and choose the browser reader. A cache hit does not open a new page.

## Scope

- Profiles are selected in order, separately per host. Each page gets a fresh context. Its subrequests share the route. Screenshots reuse the last successful profile for that URL for up to two minutes, with at most 20 URLs retained.
- The browser identifies itself as `DataRelayLab/1.0 (profile-name) Chromium/version`. Locale, time zone and viewport are Chromium context settings. TLS, canvas, WebGL and automation signals stay native.
- Use 1 to 12 distinct profile names containing lowercase letters, digits or hyphens. Defaults are `en-US`, `UTC` and 1280 × 800. The viewport must fit the evidence crop of 760 × 400 and stay within 1920 × 1200.
- Only exact configured hosts may be visited through the gate. HTTPS, public DNS checks and download limits still apply. A failed open leaves the profile in place and causes no automatic retry.
- A region change can alter currency, decimal marks and the underlying quote. The server-side publisher rejects lab readings even on cache hits. Use a separate test instance and keep lab results out of manually signed transactions.
- Stop the worker, remove `BROWSER_LAB` and restart with a clean inspector cache to return to the standard reader.
