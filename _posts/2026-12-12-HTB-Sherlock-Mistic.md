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
  A["1 · Initial access<br/>Domino Cafe error, victim finds Unknown_Gaurdian on Reddit"] --> B
  B["2 · Remote session<br/>Quick Assist 2.0.35.0, 09:44 - 09:56 UTC"] --> C
  C["3 · Persistence<br/>Remote Utilities 7.8.4.0 (rutserv.exe), password blazikenmaster"] --> D
  D["4 · Return<br/>Back in through Remote Utilities from 198.13.159.44 at 11:32"] --> E
  E["5 · DLL sideloading<br/>MpExtMs.exe + version.dll proxy, C2 payload EndpointDlp.dll"] --> F
  F["6 · Staging and exfil<br/>Temp\3gh4tn4.zip sent out with curl.exe"] --> G
  G["7 · Credential theft<br/>LaZagne reads the victim's DPAPI CREDHIST"]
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

![Edge History query](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s1-browser-history.webp)

The Bing searches point to the game **Domino Cafe**, and the victim then opened the Reddit profile **Unknown_Gaurdian**.

## Tasks 3 & 4: the remote tool

Prefetch shows what ran and when.

```bash
python3 pf.py Windows/Prefetch/QUICKASSIST.EXE-998AC1EF.pf
```

![Prefetch parsing](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s2-prefetch.webp)

The package path is `MicrosoftCorporationII.QuickAssist_2.0.35.0_x64` with a last run of 09:44:04. The tool is **Quick Assist 2.0.35.0**, launched at **2026-07-07 09:44:04 UTC**. The `CURL.EXE` and `LAZAGNE.EXE` Prefetch entries in this output come back in Tasks 15 and 17.

## Tasks 5, 6 & 7: the Quick Assist session

The new Quick Assist is a WebView2 app, so its session data sits in `Local Storage/leveldb`. My script reads the `QA_*` keys and decodes the JWT in the `token` field.

```bash
python3 qa_leveldb.py \
  ".../RemoteHelp/EBWebView/Default/Local Storage/leveldb/000003.log"
```

![Quick Assist leveldb and decoded JWT](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s3-quickassist.webp)

The `date` field gives the time the code was entered: **2026-07-07 09:45:07 UTC** (Task 5).

Tasks 6 and 7 are where the obvious values are wrong. The GUID `af5ebcae-...` and the full `sk` value `l9lk8r_71021126` were both rejected. The right answers need one more layer:

- The decoded JWT carries `resourceId`, the ACS resource hosting the session. That is the RID **`c4c6bd61-da99-49e8-b3fa-0fe92ea65ac5`** (Task 7).
- `sk` follows the pattern `<passcode>_<instance>`, so the session code is the passcode part: **`l9lk8r`** (Task 6), starting with a lowercase L.

![Tasks 4 to 6 solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/htb-tasks-4-6.webp)

## Task 9: end of the session

The heartbeat keeps ticking after the session ends, so the explicit navigation history of the WebView is the safer source.

```bash
sqlite3 ".../EBWebView/Default/History" \
  "SELECT v.visit_time, u.url FROM visits v JOIN urls u ON u.id=v.url
   WHERE u.url LIKE '%remoteassistance%' ORDER BY v.visit_time;"
```

![Quick Assist WebView History](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s7-qa-history.webp)

The navigation to `/status/endednoreconnect` marks the end of the session: **2026-07-07 09:56:56 UTC**.

## Tasks 8 & 10: Remote Utilities persistence

With interactive access, the attacker installed an unattended tool. Prefetch and Amcache point to **Remote Utilities 7.8.4.0** (`XP_N_.exe`, `rutserv.exe`). Its access password is stored as SHA-512 in the `SOFTWARE` hive.

```bash
# pull the hash from the Security value under Usoris\...\Parameters, then crack it
regipy-dump SOFTWARE | grep single_password_hash
hashcat -m 1700 ru_hash.txt /usr/share/wordlists/rockyou.txt
```

![Extracting and verifying the Remote Utilities password](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s4-ru-password.webp)

The password is **blazikenmaster**. RU 7.x hashes the password as UTF-16LE, so a manual `sha512` check only matches with that encoding.

## Tasks 11 & 12: the attacker comes back

The Remote Utilities host log records the return connection and the file transfer.

```bash
grep -iE 'Access granted|File received' \
  "ProgramData/Remote Utilities/Logs/rut_log_2026-07.html"
```

![Remote Utilities host log](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s8-ru-log.webp)

The attacker came back from **198.13.159.44** (Task 11) and uploaded **C:\Users\J0hnS\Downloads\Ubisoft.7z** (Task 12).

## Tasks 13 & 14: DLL sideloading

An `$MFT` timeline shows a new folder, `AppData\Local\PlatformServices\`, holding `mpextms.exe` (Microsoft-signed), `version.dll`, `orig_version.dll` and `EndpointDlp.dll`. That is a sideloading layout: the legitimate **MpExtMs.exe** (Task 13) loads a malicious DLL from its own folder. To tell the proxy DLL apart from the real backdoor, I read the Defender log.

```bash
tr -d '\000' < MPLog-20260707-012555.log | grep -iE 'SideLoad|Infected'
```

![Defender MPLog: version.dll vs EndpointDlp.dll](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s5-defender-mplog.webp)

`version.dll` is only flagged as `BM_IsPotentialSideLoad`, while `EndpointDlp.dll` shows up as "Infected file found in trust check". The C2 backdoor is **C:\Users\J0hnS\AppData\Local\PlatformServices\EndpointDlp.dll** (Task 14).

## Task 15: exfil staging

The `curl.exe` Prefetch entry shows two runs that touched a single data file.

```bash
python3 pf.py Windows/Prefetch/CURL.EXE-669CD8D3.pf
```

The staged file is **C:\Users\J0hnS\AppData\Local\Temp\3gh4tn4.zip**. It had already been deleted, so Prefetch is the only reference left.

## Task 16: SHA256 of the credential stealer

`LaZagne.exe` ran from Downloads (`SMS threat match: HackTool:Win32/LaZagne`). The binary is gone, but Amcache kept its SHA1.

```bash
python3 amcache.py Amcache.hve | grep -i lazagne
```

![Amcache LaZagne SHA1, pivoted to SHA256](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/s6-amcache-lazagne.webp)

Pivoting the SHA1 `3197ad76...` through threat intel gives the SHA256 **dc06d62ee95062e714f2566c95b8edaabfd387023b1bf98a09078b84007d5268**.

## Task 17: the DPAPI file in LaZagne's Prefetch

LaZagne's Prefetch lists the files it touched while running.

```bash
python3 pf.py Windows/Prefetch/LAZAGNE.EXE-C4CFF682.pf
```

One of them is the DPAPI credential history file, **C:\Users\J0hnS\AppData\Roaming\Microsoft\Protect\CREDHIST**, which lets an attacker derive older master keys and open encrypted credentials.

---

## Timeline (2026-07-07, UTC)

| Time | Event |
|---|---|
| 08:52 | Victim searches for a game fix and contacts the attacker on Reddit |
| 09:44:04 | Quick Assist launched |
| 09:45:07 | Session code entered, screen sharing starts |
| 09:53 | Remote Utilities installed (persistence) |
| 09:56:56 | Quick Assist session ends |
| 11:32 | Attacker returns through Remote Utilities from 198.13.159.44 |
| 11:34 | Ubisoft.7z dropped, EndpointDlp.dll sideloaded |
| 11:59 | 3gh4tn4.zip exfiltrated with curl |
| 12:02 | LaZagne steals credentials (CREDHIST) |

## Result

All 17 tasks solved. I was the 207th player to complete Mistic.

![Mistic solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-mistic/htb-solved.webp)

## Takeaways

- **The obvious value is not always the answer.** In Quick Assist, the session code is only the passcode part of `sk`, and the RID only appears after decoding the ACS JWT.
- **Defender logs separate proxy from payload.** In a sideloading folder, `BM_IsPotentialSideLoad` and "Infected file found in trust check" told the proxy `version.dll` apart from the backdoor `EndpointDlp.dll`.
- **Deleted does not mean gone.** Prefetch kept the exfil archive path and Amcache kept LaZagne's hash after both files were removed.
- **Legitimate tools make the best cover.** Quick Assist, Remote Utilities, a signed Microsoft binary and `curl.exe` all look normal on their own. Only the timeline shows the attack.
