---
title: "HTB Sherlock: Mistic - Fake Tech Support, Quick Assist and DLL Sideloading"
author: Cyphera
date: 2026-12-12 20:00:00 +0700
description: Walkthrough of Mistic, a Hard Hack The Box Sherlock. A KAPE triage of a game streamer's workstation shows a fake tech-support scam that went from Quick Assist to Remote Utilities persistence, DLL sideloading, curl exfiltration and LaZagne credential theft.
categories: [Writeups, Cybersecurity]
tags: [hackthebox, htb, sherlock, dfir, windows-forensics, blue-team, quick-assist, dll-sideloading]
mermaid: true
image:
  path: https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/mistic-htb-header.webp
  alt: Mistic Sherlock page on Hack The Box, rated Hard
---

> Mistic is still an active Sherlock, so every answer on this page is hidden. The method is here, the flags are not. The full values will be added once the Sherlock retires.
{: .prompt-warning }

## Scenario

A game streamer runs into a problem on their workstation and goes looking for help online. The "helper" they find is a social engineer. The workstation gets taken over and personal data is stolen. The attacker relies on legitimate remote tools throughout, so the victim feels safe the whole time.

The only evidence is `Mistic.zip`, a KAPE triage of the victim's machine.

![Mistic scenario on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/htb-scenario.webp)

| | |
|---|---|
| **Platform** | Hack The Box · Sherlock |
| **Difficulty** | Hard |
| **Category** | DFIR (Windows endpoint) |
| **Evidence** | KAPE triage: `$MFT`, `$J`, registry hives, Prefetch, event logs, Defender logs, user profile |
| **Tasks** | 17 |
| **Creator** | M4shl3 |
| **Released** | November 26, 2026 |
| **Result** | Solved, player #207 |

## Attack chain

```mermaid
flowchart TD
  A["1 · Initial access<br/>Game error, victim meets the attacker on Reddit"] --> B
  B["2 · Remote session<br/>Victim opens Quick Assist and enters the attacker's session code"] --> C
  C["3 · Persistence<br/>Remote Utilities installed for unattended access"] --> D
  D["4 · Return<br/>Attacker reconnects through Remote Utilities and drops an archive"] --> E
  E["5 · DLL sideloading<br/>Signed Microsoft binary + version.dll proxy loads a C2 DLL"] --> F
  F["6 · Staging and exfil<br/>Data zipped in Temp and sent out with curl.exe"] --> G
  G["7 · Credential theft<br/>LaZagne reads the victim's DPAPI files"]
```

## Setup

I worked in WSL (Ubuntu). The archive opens with the standard HTB password, and the parsing tools go into a separate virtualenv.

```bash
unzip -P hacktheblue Mistic.zip -d evidence
python3 -m venv venv && source venv/bin/activate
pip install regipy python-evtx
```

Prefetch files were parsed with a small Python script that decompresses the Windows 10/11 MAM format. The triage comes from a compromised machine, so the evidence was kept apart from my scripts and the interpreter ran with `-I`.

---

## Tasks 1 & 2: the trigger and the attacker

Browser history is the starting point. I queried the victim's Edge History for search terms and visited Reddit profiles.

```bash
sqlite3 "Edge/User Data/Default/History" \
  "SELECT term FROM keyword_search_terms;
   SELECT url FROM urls WHERE url LIKE '%reddit.com/user/%';"
```

```text
>>> search terms (keyword_search_terms)
    ███████████ Problem  can't oepn
    ███████████ Problem Game
    cyber games arena
    gameloop download
>>> reddit visit
    https://www.reddit.com/user/████████████████/
```

The Bing searches name the game the victim had trouble with (Task 1). Right after that, the victim opened a Reddit user profile, the attacker's account (Task 2).

## Tasks 3 & 4: the remote tool

Prefetch shows what ran and when.

```bash
python3 pf.py Windows/Prefetch/QUICKASSIST.EXE-998AC1EF.pf
python3 pf.py Windows/Prefetch/CURL.EXE-669CD8D3.pf
python3 pf.py Windows/Prefetch/LAZAGNE.EXE-C4CFF682.pf
```

```text
===  QUICKASSIST.EXE   runcount 1
  run (UTC): 2026-07-07 ██:██:██
  ...\MICROSOFTCORPORATIONII.QUICKASSIST_█.█.██.█_X64__...\QUICKASSIST.EXE

===  CURL.EXE   runcount 2
  runs (UTC): 2026-07-07 09:51:17 , 11:59:12
  ...\USERS\J0HNS\APPDATA\LOCAL\TEMP\███████.ZIP

===  LAZAGNE.EXE   runcount 4   (first: 2026-07-07 12:02:22)
  ...\USERS\J0HNS\APPDATA\ROAMING\MICROSOFT\PROTECT\████████
```

The package path carries the tool's version (Task 3), and the last-run time is the launch time (Task 4). The `CURL.EXE` and `LAZAGNE.EXE` entries come back in Tasks 15 and 17.

## Tasks 5, 6 & 7: the Quick Assist session

The new Quick Assist is a WebView2 app, so its session data sits in `Local Storage/leveldb`. My script reads the `QA_*` keys and decodes the JWT in the `token` field.

```bash
python3 qa_leveldb.py \
  ".../RemoteHelp/EBWebView/Default/Local Storage/leveldb/000003.log"
```

```text
>>> QA_SESSIONDATA
    sk   = ██████_████████
    date = 2026-07-07 ██:██:██ UTC
>>> ACS JWT payload (decoded)
    resourceId = ████████-████-████-████-████████████
    skypeid    = acs:████████-████-████-████-████████████_0000002f-...
```

The `date` field is when the code was entered (Task 5).

Tasks 6 and 7 are where the obvious values are wrong. The GUID in local storage and the full `sk` value were both rejected. The right answers need one more layer:

- The decoded JWT carries `resourceId`, the ACS resource hosting the session. That is the RID (Task 7).
- `sk` follows the pattern `<passcode>_<instance>`, so the session code is only the passcode part (Task 6).

![Tasks 4 to 6 on Hack The Box, answers blurred](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/htb-tasks-4-6-redacted.webp)

## Task 9: end of the session

The heartbeat keeps ticking after the session ends, so the explicit navigation history of the WebView is the safer source.

```bash
sqlite3 ".../EBWebView/Default/History" \
  "SELECT v.visit_time, u.url FROM visits v JOIN urls u ON u.id=v.url
   WHERE u.url LIKE '%remoteassistance%' ORDER BY v.visit_time;"
```

```text
>>> Quick Assist session navigation (UTC)
    ██:██:██ /
    ██:██:██ /roleselection
    ██:██:██ /screenshare
    ██:██:██ /status/endednoreconnect
```

The navigation to `/status/endednoreconnect` marks the end of the session (Task 9).

## Tasks 8 & 10: Remote Utilities persistence

With interactive access, the attacker installed an unattended tool. Prefetch and Amcache point to Remote Utilities (`XP_N_.exe`, `rutserv.exe`), and the same entries give its version (Task 8). The access password is stored as SHA-512 in the `SOFTWARE` hive.

```bash
# pull the hash from the Security value under Usoris\...\Parameters, then crack it
regipy-dump SOFTWARE | grep single_password_hash
hashcat -m 1700 ru_hash.txt /usr/share/wordlists/rockyou.txt
```

```text
>>> single_password_hash  (SHA-512, from value 'Security')
    ████████████████████████████████████████████████████████████████
    ████████████████████████████████████████████████████████████████
>>> cracked: ██████████████
```

The cracked value is the access password (Task 10). RU 7.x hashes the password as UTF-16LE, so a manual `sha512` check only matches with that encoding.

## Tasks 11 & 12: the attacker comes back

The Remote Utilities host log records the return connection and the file transfer.

```bash
grep -iE 'Access granted|File received' \
  "ProgramData/Remote Utilities/Logs/rut_log_2026-07.html"
```

```text
11:32:36  ███.██.███.██  Access granted
11:34:20  File received: C:\Users\J0hnS\Downloads\██████████
```

The `Access granted` line gives the attacker's IP (Task 11), and the `File received` line gives the uploaded file (Task 12).

## Tasks 13 & 14: DLL sideloading

An `$MFT` timeline shows a new folder, `AppData\Local\PlatformServices\`, holding a Microsoft-signed executable, `version.dll`, `orig_version.dll` and one more DLL. That is a sideloading layout: a legitimate binary (Task 13) loads a malicious DLL from its own folder. To tell the proxy DLL apart from the real backdoor, I read the Defender log.

```bash
tr -d '\000' < MPLog-20260707-012555.log | grep -iE 'SideLoad|Infected'
```

```text
[version.dll]   11:51:59  original file name "BM_IsPotentialSideLoad"
                ...\PlatformServices\version.dll

[███████████]   11:52:00  Infected file found in trust check
                ...\PlatformServices\███████████
```

`version.dll` is only flagged as `BM_IsPotentialSideLoad`, so it is just the proxy. The other DLL shows up as "Infected file found in trust check", and that one is the C2 backdoor (Task 14).

## Task 15: exfil staging

The `curl.exe` Prefetch entry from Task 3 shows two runs that touched a single data file in `Temp`. That archive is the staged data (Task 15). It had already been deleted, so Prefetch is the only reference left.

## Task 16: SHA256 of the credential stealer

`LaZagne.exe` ran from Downloads (`SMS threat match: HackTool:Win32/LaZagne`). The binary is gone, but Amcache kept its SHA1.

```bash
python3 amcache.py Amcache.hve | grep -i lazagne
```

```text
>>> InventoryApplicationFile  (binary deleted, hash still recorded)
    path : c:\users\j0hns\downloads\lazagne.exe
    sha1 : ████████████████████████████████████████
    size : 10136093
```

Pivoting that SHA1 through threat intel gives the SHA256 (Task 16).

## Task 17: the DPAPI file in LaZagne's Prefetch

LaZagne's Prefetch (see Task 3) lists the files it touched while running. One of them is a DPAPI file under `AppData\Roaming\Microsoft\Protect\` that lets an attacker derive older master keys and open encrypted credentials (Task 17).

---

## Timeline (2026-07-07, UTC)

| Time | Event |
|---|---|
| 08:52 | Victim searches for a game fix and contacts the attacker on Reddit |
| <span class="redacted">00:00:00</span> | Quick Assist launched |
| <span class="redacted">00:00:00</span> | Session code entered, screen sharing starts |
| 09:53 | Remote Utilities installed (persistence) |
| <span class="redacted">00:00:00</span> | Quick Assist session ends |
| 11:32 | Attacker returns through Remote Utilities |
| 11:34 | Archive dropped, backdoor DLL sideloaded |
| 11:59 | Staged archive exfiltrated with curl |
| 12:02 | LaZagne steals credentials |

## Result

All 17 tasks solved. I was the 207th player to complete Mistic.

![Mistic solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/htb-solved.webp)

## Takeaways

- **The obvious value is not always the answer.** In Quick Assist, the session code is only the passcode part of `sk`, and the RID only appears after decoding the ACS JWT.
- **Defender logs separate proxy from payload.** In a sideloading folder, `BM_IsPotentialSideLoad` and "Infected file found in trust check" told the proxy `version.dll` apart from the backdoor.
- **Deleted does not mean gone.** Prefetch kept the exfil archive path and Amcache kept LaZagne's hash after both files were removed.
- **Legitimate tools make the best cover.** Quick Assist, Remote Utilities, a signed Microsoft binary and `curl.exe` all look normal on their own. Only the timeline shows the attack.
