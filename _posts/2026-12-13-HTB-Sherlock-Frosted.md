---
title: "HTB Sherlock: Frosted - Memory Forensics on a Live CRIU Container Checkpoint"
author: Cyphera
date: 2026-12-13 20:00:00 +0700
description: Walkthrough of Frosted, a Hard Hack The Box Sherlock. A CRIU checkpoint of a running Kubernetes pod reveals an OGNL SSTI through a trusted report workflow, a deleted XMRig config still held in memory, a C2 thread disguised as a JIT compiler thread and a staged recon archive.
categories: [Writeups, Cybersecurity]
tags: [hackthebox, htb, sherlock, dfir, memory-forensics, kubernetes, container-security, criu, blue-team]
mermaid: true
image:
  path: https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-frosted/frosted-htb-header.webp
  alt: Frosted Sherlock page on Hack The Box, rated Hard
---

## Scenario

FrostLine Analytics, an internal data reporting firm, notices one of its container services opening an outbound connection it should never make. Instead of killing the container, the security team checkpoints it while it is still running, so its memory survives, and pulls it offline for analysis.

The evidence is a single archive, `Frosted.zip`, holding a CRIU checkpoint of a Kubernetes pod. The job is to rebuild the compromise from that memory snapshot.

![Frosted scenario on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-frosted/htb-scenario.webp)

| | |
|---|---|
| **Platform** | Hack The Box · Sherlock |
| **Difficulty** | Hard |
| **Category** | DFIR (container and memory forensics) |
| **Evidence** | CRIU checkpoint of pod `reporting-worker` (`reporting-ns`), image `frosted-report-svc:1.2.1` |
| **Tasks** | 10 |
| **Creator** | k33suak |
| **Released** | October 29, 2026 |
| **Result** | Solved, player #360 |

## Attack chain

```mermaid
flowchart TD
  A["1 · Initial access<br/>POST /api/v1/report from 27.34.64.82 (Python-urllib)"] --> B
  B["2 · OGNL SSTI to RCE<br/>Trusted report workflow abused, report RPT-1057 'Untitled'"] --> C
  C["3 · Java stager<br/>local.lab.Stager, ProcessBuilder /bin/sh"] --> D & E & F
  D["4 · Covert channel<br/>10.42.0.9:38664 to 185.220.101.47:14444"]
  E["5 · Miner config /tmp/.x<br/>Deleted ghost file, XMRig pool xmrpool.eternal-hashes.net:55555"]
  F["6 · Recon (RAKSHASA)<br/>id, uname, IMDS, report-sa token, thread 'C2 CompilerThread9'"] --> G
  G["7 · Staged exfil<br/>/dev/shm/.X11-unix/.cache.tar.gz"]
```

## Setup

I worked in WSL (Ubuntu). The archive opens with the standard HTB password. I checked the checksum and then extracted the checkpoint tarball.

```bash
unzip -P hacktheblue 'Frosted (1).zip' -d frosted
sha256sum -c frosted/checkpoint-report-pod.tar.sha256sum
tar -xf frosted/checkpoint-report-pod.tar -C cp
jq '{img: .rootfsImage, checkpointed: .checkpointedTime}' cp/config.dump
```

```text
checkpoint-report-pod.tar: OK
{
  "img": "docker.io/5udn62314/frosted-report-svc:1.2.1",
  "checkpointed": "2026-06-29T03:47:05.773Z"
}
```

The checkpoint holds dozens of `core-*.img` files (one per thread), `files.img` (file and socket table), `pages-1.img` (140 MB of process memory), `pagemap-1.img`, `ghost-file-1.img`, two `tcp-stream-*.img`, plus `config.dump`, `spec.dump` and `container.log`. The dumps identify pod `reporting-worker` in namespace `reporting-ns`, a Spring Boot app running `java -jar /app/app.jar` and listening on `:8080`.

CRIU images are protobuf: two magic words at the start of each image, then repeated `length (4 bytes LE) + message` blocks. `crit` was not available on this machine, so I wrote a small protobuf parser that reads only the fields I needed. The checkpoint comes from a compromised system, so the evidence was kept apart from my scripts and the interpreter ran with `python3 -I`.

---

## Tasks 1 & 6: the outbound connection and the entry point

The scenario points straight at `files.img`. CRIU records sockets as `file_entry` type 4 (INETSK), with source port, destination port and IPv4-mapped addresses. There are three: one listener and two connections.

```bash
python3 parse_sockets.py cp/checkpoint/files.img
```

```text
=== inet sockets (file_entry type=4) ===
entry31  LISTEN       0.0.0.0:8080      ->  *:*
entry34  FIN_WAIT1    10.42.0.9:8080    ->  27.34.64.82:59006
entry36  ESTABLISHED  10.42.0.9:38664   ->  185.220.101.47:14444
```

The `:8080` listener is the legitimate service. The `ESTABLISHED` socket from the pod to **185.220.101.47:14444** is exactly the outbound connection from the scenario (Task 1). `185.220.101.0/24` is a known Tor exit range, a good fit for a hidden channel to attacker infrastructure.

The other socket is an inbound connection to `:8080` from **27.34.64.82**. An external IP hitting the reporting service directly is the initial access candidate (Task 6), and `container.log` confirms it later in Task 7.

## Tasks 2 & 3: the deleted covert channel file

Task 2 says "nothing malicious observed on disk". In CRIU that hints at a *ghost file*: a file that was unlinked but is still open in the process, so its content is captured with the checkpoint instead of living on disk. `files.img` has a regular file `/tmp/.x` opened `O_RDWR`, and `remap-fpath.img` maps it to a ghost.

```bash
python3 pb.py cp/checkpoint/files.img | grep -B1 '/tmp/.x'
python3 pb.py cp/checkpoint/remap-fpath.img
python3 pb.py cp/checkpoint/ghost-file-1.img
```

```text
[2] id = 36
[3] reg_file_entry name: "/tmp/.x"   flags=0x8002 (O_RDWR)
remap_entry  orig_id=36  remap_id=1  remap_type=GHOST
uid=1000  gid=1000  mode=0100644  dev=164  ino=323271
```

File id `36`, `/tmp/.x`, is remapped as `GHOST` to ghost `#1`. It was deleted from the filesystem, which is why the disk looked clean. The full path is **`/tmp/.x`** (Task 2).

Since the file is unlinked, its original inode cannot come from disk. The only place the number survives is the `GhostFileEntry` metadata, which keeps uid, gid, mode, dev and `ino`: **`323271`** (Task 3).

## Tasks 4 & 5: the endpoint and credentials inside the file

`/tmp/.x` is gone from disk but its content is still in process memory. Running `strings` over `pages-1.img` turns up an **XMRig** (Monero miner) config and a log line naming its source file.

```bash
strings -n 6 cp/checkpoint/pages-1.img > mem.txt
grep -m1 'xmrig' mem.txt
grep -oE '"url":"[^"]+"|"user":"[^"]+"|"pass":"[^"]+"' mem.txt | sort -u
```

```text
[xmrig] config loaded from /tmp/.x; pool=xmrpool.eternal-hashes.net:55555 worker=worker-03
"url":"xmrpool.eternal-hashes.net:55555"
"user":"49PnvHq8sLab2Tn1Qk7r6Wd4eZ9yJ3cV5bN8mA1sR2tF6gH2xK4wL7pD3qE9oU1iY5aS2dG8hC6vB6nM4kQ9TfXm7Zr3D"
"pass":"x"
```

This config is what points the container at the remote endpoint: **`xmrpool.eternal-hashes.net:55555`** (Task 4).

The auth fields follow the usual pool login pattern: `user` is the Monero wallet and `pass` is `x`. The credential is the `user:pass` pair (Task 5):

```text
49PnvHq8sLab2Tn1Qk7r6Wd4eZ9yJ3cV5bN8mA1sR2tF6gH2xK4wL7pD3qE9oU1iY5aS2dG8hC6vB6nM4kQ9TfXm7Zr3D:x
```

![Tasks 3 and 4 solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-frosted/htb-tasks-3-4.webp)

## Task 7: the abused trusted workflow

The service builds reports through `POST /api/v1/report`. Memory holds 69 report objects. Comparing their fields, one stands out: 68 are labelled `guest`, and one is labelled `staged` with owner `system`.

```bash
grep -oE '\{"id":"RPT-[0-9]+".*?"label":"[^"]+"[^}]*\}' mem.txt \
  | grep -oE '"label":"[^"]+"' | sort | uniq -c
grep -E '"label":"staged"|"owner":"system"' reports.txt
grep '27.34.64.82' cp/container.log
```

```text
     68 "label":"guest"
      1 "label":"staged"
{"id":"RPT-1057","title":"Untitled","owner":"system","label":"staged","created":"2026-06-29T03:46:14.847Z"}
03:46:14.848Z REQ ip=27.34.64.82 POST /api/v1/report ua="Python-urllib/3.13"
```

The odd one out is **`RPT-1057`**, titled **`Untitled`**, created at `03:46:14.847Z`. `container.log` shows a `POST /api/v1/report` from `27.34.64.82` with User-Agent `Python-urllib/3.13` at `03:46:14.848Z`, one millisecond later. The attacker injected the payload through the legitimate report workflow (OGNL SSTI, with `ognl-3.3.4.jar` on the classpath), and running it produced `RPT-1057`. The answer is **`RPT-1057, Untitled`** (Task 7), and it also confirms `27.34.64.82` for Task 6.

## Task 8: the service account token

The recon payload, tagged `RAKSHASA-RECON` in memory, dumped pod metadata including the service account token. Decoding the JWT gives its expiry.

```bash
grep -oE 'sa_token[^,]+eyJ[A-Za-z0-9._-]+' mem.txt | head -1
echo "<payload>" | base64 -d | jq '{sub, iat, exp}'
date -u -d @1814239749 '+%Y-%m-%d %H:%M:%S'
```

```text
{
  "sub": "system:serviceaccount:reporting-ns:report-sa",
  "iat": 1782703749,
  "exp": 1814239749
}
2027-06-29 03:29:09
```

The subject is `system:serviceaccount:reporting-ns:report-sa`, a token that can grant cluster-wide access. It was issued at `2026-06-29 03:29:09` with a one-year TTL, so it expires at **`2027-06-29 03:29:09`** (Task 8). Following the DevSecOps checklist, it has to be treated as compromised and rotated.

## Task 9: the thread behind the malicious activity

The OS-level thread name (`comm`) is stored in each `core-*.img`, but Linux cuts it at 15 characters. At that level everything looks like ordinary JVM and Tomcat threads. The full Java names are in memory, and one of them sits right next to the payload code.

```bash
python3 core_comm.py cp/checkpoint/core-*.img
grep -aE 'local/lab/Stager|new Thread|CompilerThread9' mem.txt | sort -u
```

```text
tid  1  java              tid 33  http-nio-8080-e
tid  9  GC Thread#0       tid 20  C2 CompilerThre
tid 14  VM Thread         tid 54  C2 CompilerThre
...
local/lab/Stager   Stager.java   local/lab/Stager$$Lambda$784
java/lang/ProcessBuilder   /bin/sh
(Ljava/lang/Runnable;Ljava/lang/String;)V   C2 CompilerThread9
```

The payload loads a class `local.lab.Stager` that calls `ProcessBuilder /bin/sh` and starts a thread with `new Thread(runnable, "C2 CompilerThread9")`. The name copies the JIT compiler threads so it blends in with the rest of the JVM. The number gives it away: the pod has only 2 vCPUs, so there is no way the JVM would run nine C2 compiler threads. The malicious thread is **`C2 CompilerThread9`** (Task 9).

## Task 10: the exfil archive

The commands the stager ran are still intact in memory, including the step that packs up the recon output.

```bash
grep -aE 'tar -czf|BHAIRAV|X11-unix' mem.txt | sort -u
grep -a 'RAKSHASA\|operator=bhairav' cp/checkpoint/ghost-file-1.img
```

```text
mkdir -p /dev/shm/.X11-unix && { id; uname -a; echo BHAIRAV-WAS-HERE; } > /tmp/r.txt \
  && tar -czf /dev/shm/.X11-unix/.cache.tar.gz -C /tmp r.txt && rm -f /tmp/r.txt
campaign=RAKSHASA  operator=bhairav  worker=worker-03
```

The command collects `id` and `uname -a` into `/tmp/r.txt`, packs it with `tar`, and deletes the temp file. The archive is hidden under `/dev/shm/.X11-unix`, a path made to look like the X11 socket directory. The exfil archive is **`/dev/shm/.X11-unix/.cache.tar.gz`** (Task 10). It only holds basic system info, not report data, so nothing critical had left yet.

![Tasks 8 to 10 solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-frosted/htb-tasks-8-10.webp)

---

## Result

All 10 tasks solved. I was the 360th player to complete Frosted.

![Frosted solved on Hack The Box](https://cdn.jsdelivr.net/gh/firmansyahdzakwanarifien/firmansyahdzakwanarifien-assets@main/blog/img/posts/htb-frosted/htb-solved.webp)

## Takeaways

- **Checkpoint, don't kill.** Every answer here lived in RAM: the sockets, the deleted `/tmp/.x`, the miner config, the thread names and the JWT. Stopping the container would have destroyed all of it.
- **Read the format, not just the strings.** Without `crit`, each artifact came from raw protobuf: sockets and files from `files.img`, the inode from `GhostFileEntry`, thread names from `core-*.img`.
- **Correlate down to the millisecond.** The match between `RPT-1057`'s creation time and the attacker's POST in `container.log` is what tied the trusted workflow to the RCE.
- **Disguises break on context.** `C2 CompilerThread9` looks normal until you remember the pod has 2 vCPUs, and `/dev/shm/.X11-unix` looks normal until you notice there is no X server in a Spring Boot container.
