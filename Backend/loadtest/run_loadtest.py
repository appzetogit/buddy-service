"""Staged JMeter load test with live server monitoring and automatic abort.

Read-only traffic only. Temporarily raises RATE_LIMIT_MAX on the server (restored in `finally`).
Usage: python run_loadtest.py <out_dir> <ssh_password_file>
"""
import csv, json, os, re, subprocess, sys, threading, time
import paramiko

OUT = sys.argv[1]
PW = open(sys.argv[2]).read().strip()
HERE = os.path.dirname(os.path.abspath(__file__))
JMX = os.path.join(HERE, "buddy-readonly-load.jmx")
JMETER = r"C:\Program Files\apache-jmeter-5.6.3\bin\jmeter.bat"
ENVF = "/root/Buddy-service/Backend/.env"
BAK = f"{ENVF}.bak-loadtest-{int(time.time())}"  # unique per run, so a restore always returns THIS run's starting .env
STAGES = [  # users, ramp seconds, total seconds
    (100, 20, 140),
    (250, 30, 150),
    (500, 45, 165),
    (750, 60, 180),
    (1000, 60, 240),
    (1500, 90, 270),   # bonus stage, only runs if 1000 was healthy
]
ABORT_ERR_PCT = 10.0   # errors in the last 30 s
ABORT_AVG_MS = 8000    # average response in the last 30 s
ABORT_LOAD1 = 12.0     # 4 cores x 3
ABORT_MEM_MB = 1500    # MemAvailable
os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, "run.log"), "a", encoding="utf8")


def log(*a):
    line = time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a)
    print(line, flush=True)
    LOG.write(line + "\n"); LOG.flush()


def connect():
    c = paramiko.SSHClient(); c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect("187.127.130.110", username="root", password=PW, timeout=30, banner_timeout=30)
    c.get_transport().set_keepalive(15)
    return c


ssh = connect()
ssh_lock = threading.Lock()


def run(cmd, timeout=60):
    global ssh
    with ssh_lock:
        try:
            _, o, e = ssh.exec_command(cmd, timeout=timeout)
            return o.read().decode("utf8", "replace")
        except Exception:
            ssh = connect()
            _, o, e = ssh.exec_command(cmd, timeout=timeout)
            return o.read().decode("utf8", "replace")


SAMPLE_CMD = (
    "cat /proc/loadavg | cut -d' ' -f1; "
    "awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo; "
    "top -bn1 | awk '/^%Cpu/{print 100-$8}'; "
    "ps -eo %cpu,rss,comm,args --no-headers | awk '$3==\"mongod\"{mc+=$1;mr+=$2} $3==\"nginx\"{nc+=$1} $3==\"redis-server\"{rc+=$1} /server\.js/{nd+=$1;nr+=$2} END{print int(nd*10)/10, int(nr/1024), int(mc*10)/10, int(mr/1024), int(nc*10)/10, int(rc*10)/10}'; "
    "ss -tn state established '( sport = :443 or sport = :80 )' | wc -l"
)


def sample():
    t = run(SAMPLE_CMD, 20).split("\n")
    load1, mem, cpu = float(t[0]), int(t[1]), float(t[2])
    node_cpu, node_mem, mongo_cpu, mongo_mem, nginx_cpu, redis_cpu = [float(x) for x in t[3].split()]
    return dict(load1=load1, mem_avail_mb=mem, cpu_total=cpu, node_cpu=node_cpu, node_mem_mb=node_mem,
                mongo_cpu=mongo_cpu, mongo_mem_mb=mongo_mem, nginx_cpu=nginx_cpu, redis_cpu=redis_cpu,
                conns=int(t[4]) - 1)


def health():
    out = run("curl -s -o /dev/null -w '%{http_code} %{time_total}' http://127.0.0.1:9000/api/v1/quick-commerce/health", 20)
    try:
        code, t = out.split()
        return code == "200", float(t)
    except Exception:
        return False, 99.0


def window_stats(jtl, seconds=30):
    """errors% and avg ms over the last `seconds` of the JTL."""
    try:
        with open(jtl, "rb") as f:
            f.seek(0, 2); size = f.tell(); f.seek(max(0, size - 400000))
            lines = f.read().decode("utf8", "replace").split("\n")[1:]
        now_ms = time.time() * 1000
        n = err = tot = 0
        for ln in lines:
            p = ln.split(",")
            if len(p) < 8 or not p[0].isdigit():
                continue
            if now_ms - int(p[0]) > seconds * 1000:
                continue
            n += 1; tot += int(p[1])
            if p[7] != "true":
                err += 1
        return n, (100.0 * err / n if n else 0.0), (tot / n if n else 0.0)
    except Exception:
        return 0, 0.0, 0.0


def stage(users, ramp, total, idx):
    name = f"s{idx}_{users}u"
    jtl = os.path.join(OUT, name + ".jtl")
    if os.path.exists(jtl):
        os.remove(jtl)
    env = dict(os.environ, JAVA_HOME=r"C:\Program Files\Java\jdk-17", JVM_ARGS="-Xms1g -Xmx3g")
    cmd = [JMETER, "-n", "-t", JMX, f"-Jusers={users}", f"-Jramp={ramp}", f"-Jduration={total}",
           f"-Jdir={HERE.replace(chr(92), '/')}", "-l", jtl,
           "-Jjmeter.save.saveservice.timestamp_format=ms"]
    log(f"=== STAGE {name}: users={users} ramp={ramp}s total={total}s")
    proc = subprocess.Popen(cmd, env=env, stdout=open(os.path.join(OUT, name + ".console.txt"), "w"), stderr=subprocess.STDOUT)
    t0 = time.time()
    rows = []
    abort = None
    bad_health = 0
    while proc.poll() is None:
        time.sleep(5)
        try:
            s = sample()
        except Exception as ex:
            log("sample failed", ex); continue
        n, errp, avg = window_stats(jtl)
        s.update(ts=int(time.time() * 1000), stage=name, users=users, win_req=n, win_err_pct=round(errp, 2), win_avg_ms=round(avg))
        rows.append(s)
        log(f"{name} t={int(time.time()-t0):>3}s load={s['load1']} cpu={s['cpu_total']}% node={s['node_cpu']}% mongo={s['mongo_cpu']}% mem_av={s['mem_avail_mb']}MB conns={s['conns']} | last30s n={n} err={errp:.1f}% avg={avg:.0f}ms")
        past_ramp = time.time() - t0 > ramp + 15
        if s["load1"] > ABORT_LOAD1: abort = f"server load1 {s['load1']} > {ABORT_LOAD1}"
        if s["mem_avail_mb"] < ABORT_MEM_MB: abort = f"server free memory {s['mem_avail_mb']} MB < {ABORT_MEM_MB}"
        if past_ramp and n > 50 and errp > ABORT_ERR_PCT: abort = f"error rate {errp:.1f}% > {ABORT_ERR_PCT}%"
        if past_ramp and n > 50 and avg > ABORT_AVG_MS: abort = f"avg response {avg:.0f} ms > {ABORT_AVG_MS} ms"
        ok, ht = health()
        bad_health = 0 if ok and ht < 8 else bad_health + 1
        if bad_health >= 3: abort = "server health endpoint failing/slow 3x"
        if abort:
            log(f"!!! ABORT: {abort} -> stopping JMeter")
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True)
            subprocess.run(["taskkill", "/F", "/IM", "java.exe"], capture_output=True)
            break
    with open(os.path.join(OUT, name + ".server.csv"), "w", newline="") as f:
        if rows:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    return abort


results = {"stages": [], "abort": None}
try:
    log("backing up .env and raising RATE_LIMIT_MAX for the test window")
    run(f"cp {ENVF} {BAK} && sed -i 's/^RATE_LIMIT_MAX=.*/RATE_LIMIT_MAX=1000000/' {ENVF} && grep -n '^RATE_LIMIT_MAX' {ENVF}")
    run("pm2 restart Buddy-service-backend Buddy-service-api --update-env >/dev/null 2>&1; sleep 20", 60)
    ok, ht = health(); log("health after restart", ok, ht)
    if not ok:
        raise SystemExit("backend not healthy after restart")
    base = sample(); log("baseline", base)
    json.dump(base, open(os.path.join(OUT, "baseline.json"), "w"))
    for i, (u, r, t) in enumerate(STAGES, 1):
        ab = stage(u, r, t, i)
        results["stages"].append(dict(idx=i, users=u, ramp=r, total=t, aborted=ab))
        if ab:
            results["abort"] = f"stage {i} ({u} users): {ab}"
            break
        log("cooldown 40s"); time.sleep(40)
        ok, ht = health()
        if not ok:
            results["abort"] = f"unhealthy after stage {i}"; break
finally:
    log("restoring .env and restarting backend")
    try:
        log(run(f"[ -f {BAK} ] && cp {BAK} {ENVF} && grep -n '^RATE_LIMIT_MAX' {ENVF}; pm2 restart Buddy-service-backend Buddy-service-api --update-env >/dev/null 2>&1; sleep 15"), 60)
        log("health after restore", health())
    except Exception as ex:
        log("RESTORE FAILED - restore manually:", ex)
    json.dump(results, open(os.path.join(OUT, "results.json"), "w"), indent=1)
    log("done", results)
