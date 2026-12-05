"""Builds the final load-test PDF from the JTL + server CSV files of a run.
Usage: python make_report.py <run_dir> <out.pdf>
"""
import csv, glob, json, os, re, sys, collections, datetime
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image, Table, TableStyle, PageBreak, KeepTogether

RUN, OUTPDF = sys.argv[1], sys.argv[2]
IMG = os.path.join(RUN, "charts"); os.makedirs(IMG, exist_ok=True)
GREEN, DARK, RED, AMBER, BLUE = "#16A34A", "#0f172a", "#dc2626", "#f59e0b", "#2563eb"
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.alpha": .25})

# ---------- load data ----------
stages = []
for jtl in sorted(glob.glob(os.path.join(RUN, "s*_*u.jtl"))):
    name = os.path.basename(jtl)[:-4]
    users = int(re.search(r"_(\d+)u", name).group(1))
    rows = []
    with open(jtl, encoding="utf8", errors="replace") as f:
        for r in csv.DictReader(f):
            try:
                rows.append((int(r["timeStamp"]), int(r["elapsed"]), r["label"], r["responseCode"], r["success"] == "true", int(r["bytes"] or 0), int(r["Latency"] or 0), int(r["Connect"] or 0)))
            except Exception:
                pass
    if not rows:
        continue
    srv = []
    sp = os.path.join(RUN, name + ".server.csv")
    if os.path.exists(sp):
        srv = list(csv.DictReader(open(sp)))
    stages.append(dict(name=name, users=users, rows=rows, srv=srv))
if not stages:
    sys.exit("no stage data")
results = json.load(open(os.path.join(RUN, "results.json"))) if os.path.exists(os.path.join(RUN, "results.json")) else {}
baseline = json.load(open(os.path.join(RUN, "baseline.json"))) if os.path.exists(os.path.join(RUN, "baseline.json")) else {}


def pct(a, p):
    return float(np.percentile(a, p)) if len(a) else 0.0


for s in stages:
    r = s["rows"]
    # steady state = after the ramp (drop first 25 % of the time)
    t0, t1 = r[0][0], max(x[0] for x in r)
    ramp_cut = t0 + 0.30 * (t1 - t0)
    steady = [x for x in r if x[0] >= ramp_cut] or r
    s["steady"] = steady
    el = np.array([x[1] for x in steady])
    dur = max(1, (max(x[0] for x in steady) - min(x[0] for x in steady)) / 1000.0)
    s.update(n=len(r), n_steady=len(steady), rps=len(steady) / dur, avg=float(el.mean()), p50=pct(el, 50), p90=pct(el, 90), p95=pct(el, 95), p99=pct(el, 99),
             mx=float(el.max()), err=100.0 * sum(1 for x in steady if not x[4]) / len(steady), err_all=100.0 * sum(1 for x in r if not x[4]) / len(r),
             mb=sum(x[5] for x in steady) / 1048576.0 / dur * 8, dur=dur)
    sv = s["srv"]
    ss = [x for x in sv if int(x["ts"]) >= ramp_cut] or sv
    f = lambda k: [float(x[k]) for x in ss] if ss else [0]
    s.update(cpu=float(np.mean(f("cpu_total"))), cpu_max=float(np.max(f("cpu_total"))), load=float(np.mean(f("load1"))), load_max=float(np.max(f("load1"))),
             mem_min=float(np.min(f("mem_avail_mb"))), mongo=float(np.mean(f("mongo_cpu"))), conns=float(np.max(f("conns"))))

# ---------- charts ----------
users = [s["users"] for s in stages]


def save(fig, name):
    p = os.path.join(IMG, name); fig.tight_layout(); fig.savefig(p, dpi=170); plt.close(fig); return p


c = {}
fig, ax = plt.subplots(figsize=(7.2, 3.3))
ax.plot(users, [s["rps"] for s in stages], "-o", color=GREEN, lw=2)
for u, s in zip(users, stages): ax.annotate(f"{s['rps']:.0f}", (u, s["rps"]), textcoords="offset points", xytext=(0, 7), ha="center")
ax.set_xlabel("Concurrent virtual users"); ax.set_ylabel("Throughput (requests / second)"); ax.set_title("Throughput vs users (steady state)")
c["tp"] = save(fig, "tp.png")

fig, ax = plt.subplots(figsize=(7.2, 3.3))
for k, col, lab in [("avg", GREEN, "average"), ("p90", BLUE, "p90"), ("p95", AMBER, "p95"), ("p99", RED, "p99")]:
    ax.plot(users, [s[k] for s in stages], "-o", color=col, label=lab, lw=2)
ax.axhline(1000, color="#94a3b8", ls="--", lw=1); ax.text(users[0], 1000, " 1 s target", va="bottom", color="#64748b", fontsize=8)
ax.set_xlabel("Concurrent virtual users"); ax.set_ylabel("Response time (ms)"); ax.set_title("Response time vs users"); ax.legend(frameon=False)
c["rt"] = save(fig, "rt.png")

fig, ax = plt.subplots(figsize=(7.2, 3.0))
bars = ax.bar([str(u) for u in users], [s["err"] for s in stages], color=[GREEN if s["err"] < 1 else (AMBER if s["err"] < 5 else RED) for s in stages])
for b, s in zip(bars, stages): ax.text(b.get_x() + b.get_width() / 2, b.get_height(), f"{s['err']:.2f}%", ha="center", va="bottom")
ax.set_xlabel("Concurrent virtual users"); ax.set_ylabel("Failed requests (%)"); ax.set_title("Error rate per stage")
c["err"] = save(fig, "err.png")

# timeline
allrows = sorted((x for s in stages for x in s["rows"]), key=lambda x: x[0])
T0 = allrows[0][0]
bucket = collections.defaultdict(list)
for x in allrows: bucket[int((x[0] - T0) / 5000)].append(x)
bx = sorted(bucket)
fig, axs = plt.subplots(3, 1, figsize=(7.2, 6.4), sharex=True)
tm = [b * 5 / 60 for b in bx]
axs[0].plot(tm, [len(bucket[b]) / 5 for b in bx], color=GREEN); axs[0].set_ylabel("req / s"); axs[0].set_title("Whole test timeline (5 s buckets)")
axs[1].plot(tm, [np.mean([x[1] for x in bucket[b]]) for b in bx], color=BLUE, label="avg"); axs[1].plot(tm, [pct([x[1] for x in bucket[b]], 95) for b in bx], color=AMBER, label="p95"); axs[1].set_ylabel("response ms"); axs[1].legend(frameon=False)
axs[2].plot(tm, [100.0 * sum(1 for x in bucket[b] if not x[4]) / len(bucket[b]) for b in bx], color=RED); axs[2].set_ylabel("errors %"); axs[2].set_xlabel("minutes since start")
for s in stages:
    st = (min(x[0] for x in s["rows"]) - T0) / 60000
    for a in axs: a.axvline(st, color="#94a3b8", lw=.8, ls=":")
    axs[0].text(st, axs[0].get_ylim()[1] * .92, f" {s['users']}u", fontsize=7, color="#475569")
c["tl"] = save(fig, "tl.png")

# server resources
sv_all = [x for s in stages for x in s["srv"]]
if sv_all:
    T0s = min(int(x["ts"]) for x in sv_all)
    tt = [(int(x["ts"]) - T0s) / 60000 for x in sv_all]
    fig, axs = plt.subplots(4, 1, figsize=(7.2, 7.4), sharex=True)
    axs[0].plot(tt, [float(x["cpu_total"]) for x in sv_all], color=RED); axs[0].set_ylabel("CPU % (all 4 cores)"); axs[0].set_ylim(0, 100); axs[0].set_title("Server resources during the test")
    axs[0].axhline(25, color="#94a3b8", ls="--", lw=1); axs[0].text(tt[0], 26, " 25% = one full core", fontsize=7, color="#64748b")
    axs[1].plot(tt, [float(x["load1"]) for x in sv_all], color=AMBER); axs[1].set_ylabel("load average (1m)"); axs[1].axhline(4, color="#94a3b8", ls="--", lw=1); axs[1].text(tt[0], 4.1, " 4 = all cores busy", fontsize=7, color="#64748b")
    axs[2].plot(tt, [float(x["mem_avail_mb"]) / 1024 for x in sv_all], color=GREEN); axs[2].set_ylabel("free memory (GB)")
    axs[3].plot(tt, [float(x["conns"]) for x in sv_all], color=BLUE); axs[3].set_ylabel("open connections"); axs[3].set_xlabel("minutes since start")
    c["srv"] = save(fig, "srv.png")

# per-endpoint (highest completed stage)
top = stages[-1]
ep = collections.defaultdict(list)
for x in top["steady"]: ep[x[2]].append(x)
eprows = []
for lab, v in ep.items():
    e = np.array([x[1] for x in v])
    eprows.append(dict(label=lab, n=len(v), avg=e.mean(), p95=pct(e, 95), p99=pct(e, 99), mx=e.max(), err=100.0 * sum(1 for x in v if not x[4]) / len(v), kb=np.mean([x[5] for x in v]) / 1024))
eprows.sort(key=lambda r: -r["p95"])
fig, ax = plt.subplots(figsize=(7.2, 4.4))
ys = np.arange(len(eprows))
ax.barh(ys, [r["p95"] for r in eprows], color=[RED if r["p95"] > 1500 else (AMBER if r["p95"] > 700 else GREEN) for r in eprows])
ax.set_yticks(ys); ax.set_yticklabels([r["label"] for r in eprows], fontsize=7.5); ax.invert_yaxis(); ax.set_xlabel("p95 response time (ms)")
ax.set_title(f"Slowest endpoints at {top['users']} users (p95)")
c["ep"] = save(fig, "ep.png")

fig, ax = plt.subplots(figsize=(7.2, 4.2))
labels = sorted({x[2] for s in stages for x in s["steady"]})
M = np.array([[pct([x[1] for x in s["steady"] if x[2] == l], 95) or np.nan for s in stages] for l in labels])
im = ax.imshow(M, aspect="auto", cmap="RdYlGn_r", vmin=0, vmax=max(2500, np.nanmax(M) if M.size else 0))
ax.set_xticks(range(len(stages))); ax.set_xticklabels([f"{s['users']}u" for s in stages]); ax.set_yticks(range(len(labels))); ax.set_yticklabels(labels, fontsize=7)
for i in range(M.shape[0]):
    for j in range(M.shape[1]):
        if not np.isnan(M[i, j]): ax.text(j, i, f"{M[i, j]:.0f}", ha="center", va="center", fontsize=7)
ax.set_title("p95 (ms) heat-map: endpoint x load"); ax.grid(False); fig.colorbar(im, ax=ax, fraction=.03)
c["heat"] = save(fig, "heat.png")

fig, ax = plt.subplots(figsize=(7.2, 3.2))
for s, col in zip(stages, [GREEN, BLUE, AMBER, "#9333ea", RED]):
    e = np.sort([x[1] for x in s["steady"]]); ax.plot(e, np.linspace(0, 100, len(e)), color=col, label=f"{s['users']} users", lw=1.8)
ax.set_xscale("log"); ax.set_xlabel("response time (ms, log scale)"); ax.set_ylabel("% of requests faster than"); ax.set_title("Response-time distribution (CDF)"); ax.legend(frameon=False)
c["cdf"] = save(fig, "cdf.png")

fig, axs = plt.subplots(1, 2, figsize=(7.2, 3.1))
cnt = collections.Counter(("Quick Commerce" if x[2].startswith("QC") else "Food" if x[2].startswith("Food") else "Website") for x in top["steady"])
axs[0].pie(cnt.values(), labels=cnt.keys(), autopct="%1.0f%%", colors=[GREEN, BLUE, AMBER], textprops={"fontsize": 8}); axs[0].set_title("Traffic mix")
szs = sorted(eprows, key=lambda r: -r["kb"])[:7]
axs[1].barh([r["label"] for r in szs], [r["kb"] for r in szs], color=BLUE); axs[1].invert_yaxis(); axs[1].tick_params(axis="y", labelsize=7); axs[1].set_xlabel("avg response size (KB, gzip)"); axs[1].set_title("Heaviest responses")
c["mix"] = save(fig, "mix.png")

fig, axs = plt.subplots(1, 2, figsize=(7.2, 3.0))
axs[0].plot(users, [s["cpu"] for s in stages], "-o", color=RED); axs[0].set_xlabel("users"); axs[0].set_ylabel("avg server CPU % (4 cores)"); axs[0].set_title("CPU vs users"); axs[0].set_ylim(0, 100)
axs[1].plot(users, [s["rps"] / max(s["cpu"], 1) for s in stages], "-o", color=GREEN); axs[1].set_xlabel("users"); axs[1].set_ylabel("req/s per 1% CPU"); axs[1].set_title("Efficiency")
c["cpu"] = save(fig, "cpu.png")

# ---------- verdict ----------
last_ok = None
for s in stages:
    if s["err"] < 1 and s["p95"] < 2000: last_ok = s
aborted = results.get("abort")
worst = stages[-1]
ok_score = 100
if aborted: ok_score -= 35
ok_score -= min(30, max(0, (worst["p95"] - 1000) / 100))
ok_score -= min(25, worst["err"] * 5)
ok_score -= 10 if worst["cpu"] > 20 and worst["cpu"] < 30 and worst["load"] > 0.9 else 0  # one core saturated
ok_score = int(max(5, min(100, ok_score)))

# ---------- PDF ----------
ss = getSampleStyleSheet()
H1 = ParagraphStyle("h1", parent=ss["Heading1"], textColor=colors.HexColor(DARK), fontSize=20, spaceAfter=6)
H2 = ParagraphStyle("h2", parent=ss["Heading2"], textColor=colors.HexColor(GREEN), fontSize=13, spaceBefore=10, spaceAfter=4)
B = ParagraphStyle("b", parent=ss["BodyText"], fontSize=9.2, leading=13)
SM = ParagraphStyle("sm", parent=B, fontSize=8, textColor=colors.HexColor("#475569"))
doc = SimpleDocTemplate(OUTPDF, pagesize=A4, leftMargin=1.6 * cm, rightMargin=1.6 * cm, topMargin=1.5 * cm, bottomMargin=1.5 * cm, title="Buddy Services - JMeter Load Test Report")


def tbl(data, widths=None, head=True, zebra=True, fs=8):
    t = Table(data, colWidths=widths, repeatRows=1 if head else 0)
    st = [("FONTSIZE", (0, 0), (-1, -1), fs), ("GRID", (0, 0), (-1, -1), .3, colors.HexColor("#cbd5e1")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]
    if head: st += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(DARK)), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold")]
    if zebra:
        for i in range(1, len(data)):
            if i % 2 == 0: st.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#f1f5f9")))
    t.setStyle(TableStyle(st)); return t


def img(p, w=17.6):
    from PIL import Image as PI
    iw, ih = PI.open(p).size
    return Image(p, width=w * cm, height=w * cm * ih / iw)


E = []
E.append(Paragraph("Buddy Services - Load &amp; Performance Test Report", H1))
E.append(Paragraph(f"Apache JMeter 5.6.3 &nbsp;|&nbsp; target: https://sooperbuddy.in (production) &nbsp;|&nbsp; {datetime.date.today():%d %b %Y} &nbsp;|&nbsp; goal: 1000 concurrent customers", SM))
E.append(Spacer(1, 8))
verdict_col = GREEN if ok_score >= 75 else (AMBER if ok_score >= 50 else RED)
verdict = ("PASSED - handles 1000 concurrent users" if (not aborted and worst["err"] < 1 and worst["p95"] < 2000) else
           ("PARTIAL - works, but slows down / needs tuning at 1000 users" if (not aborted and worst["err"] < 5) else "NOT READY - stopped / degraded before 1000 users"))
E.append(Table([[Paragraph(f"<font color='white' size=14><b>{verdict}</b></font>", B), Paragraph(f"<font color='white' size=22><b>{ok_score}/100</b></font><br/><font color='white' size=7>performance score</font>", B)]],
               colWidths=[13 * cm, 4.6 * cm], style=[("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(verdict_col)), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 10), ("BOTTOMPADDING", (0, 0), (-1, -1), 10)]))
E.append(Spacer(1, 6))
if aborted:
    E.append(Paragraph(f"<b>Test was stopped automatically:</b> {aborted}. Higher stages were not run on purpose (safety rule: stop on a major issue).", B))
E.append(Paragraph("1. Executive summary", H2))
lines = [
    f"Highest stage reached: <b>{worst['users']} concurrent users</b>; throughput there <b>{worst['rps']:.0f} requests/s</b> (~{worst['rps'] * 3600 / 1000:.0f}k requests/hour).",
    f"At {worst['users']} users: average <b>{worst['avg']:.0f} ms</b>, p95 <b>{worst['p95']:.0f} ms</b>, p99 <b>{worst['p99']:.0f} ms</b>, errors <b>{worst['err']:.2f}%</b>.",
    (f"Best fully healthy stage: <b>{last_ok['users']} users</b> (errors &lt; 1 %, p95 &lt; 2 s)." if last_ok else "No stage met the healthy criteria (errors &lt; 1 %, p95 &lt; 2 s)."),
    f"Server (4 vCPU / 16 GB) CPU at the top stage: avg <b>{worst['cpu']:.0f}%</b>, peak {worst['cpu_max']:.0f}%; load average peak {worst['load_max']:.1f}; lowest free RAM {worst['mem_min'] / 1024:.1f} GB.",
]
for l in lines: E.append(Paragraph("&bull; " + l, B))

E.append(Paragraph("2. How the test was done", H2))
_m = ([["Item", "Detail"],
              ["Tool", "Apache JMeter 5.6.3 (CLI / non-GUI), JMX in Backend/loadtest/buddy-readonly-load.jmx"],
              ["Traffic", "Real customer browsing journeys, 50% Quick Commerce / 50% Food, plus the website index page. 1.1-2.3 s random think time between clicks."],
              ["Safety", "READ-ONLY: only GET requests. No orders, no OTP/SMS, no logins, no writes to the database."],
              ["Stages", "100 -> 250 -> 500 -> 750 -> 1000 users, each with ramp-up + steady hold, 40 s cool-down in between."],
              ["Auto-stop", "Test aborts if: errors > 10 %, avg response > 8 s, server load > 12, free RAM < 1.5 GB, or health check fails 3 times."],
              ["Rate limit", "The API allows 2500 requests per IP per 15 min. All virtual users came from ONE IP, so the limit was raised temporarily for the test window and restored afterwards."],
              ["Server", "4 vCPU, 16 GB RAM, nginx + Node (1 process) + MongoDB 8 + Redis, all on the same machine."],
              ["Load generator", "A Windows PC (4 cores). Very high stages can be limited by the generator / internet link, not only the server."]])
E.append(tbl([_m[0]] + [[r[0], Paragraph(r[1], SM)] for r in _m[1:]], [3.2 * cm, 14.4 * cm]))

E.append(Paragraph("3. Results per stage", H2))
hdr = ["Users", "Requests", "Req/s", "Avg ms", "p50", "p90", "p95", "p99", "Max", "Err %", "CPU %", "Load", "Mbit/s"]
data = [hdr] + [[s["users"], f"{s['n']:,}", f"{s['rps']:.0f}", f"{s['avg']:.0f}", f"{s['p50']:.0f}", f"{s['p90']:.0f}", f"{s['p95']:.0f}", f"{s['p99']:.0f}", f"{s['mx']:.0f}", f"{s['err']:.2f}", f"{s['cpu']:.0f}", f"{s['load_max']:.1f}", f"{s['mb']:.1f}"] for s in stages]
t = tbl(data, [1.2 * cm, 1.7 * cm] + [1.2 * cm] * 10 + [1.5 * cm], fs=7.5)
for i, s in enumerate(stages, 1):
    col = GREEN if (s["err"] < 1 and s["p95"] < 2000) else (AMBER if s["err"] < 5 else RED)
    t.setStyle(TableStyle([("TEXTCOLOR", (9, i), (9, i), colors.HexColor(col)), ("FONTNAME", (9, i), (9, i), "Helvetica-Bold")]))
E.append(t)
E.append(Paragraph("Steady-state numbers: the first 30% of each stage (ramp-up) is excluded so that start-up does not distort the percentiles. p95 = 95 out of 100 requests were faster than this.", SM))
E.append(img(c["tp"])); E.append(img(c["rt"])); E.append(PageBreak())
E.append(Paragraph("4. Errors, distribution and timeline", H2))
E.append(img(c["err"], 15)); E.append(img(c["cdf"], 15)); E.append(img(c["tl"], 15)); E.append(PageBreak())
if "srv" in c:
    E.append(Paragraph("5. Server resources", H2)); E.append(img(c["srv"], 15.5)); E.append(img(c["cpu"], 15)); E.append(PageBreak())
E.append(Paragraph(f"6. Endpoint analysis (top stage: {top['users']} users)", H2))
E.append(img(c["ep"], 15.5))
data = [["Endpoint", "Hits", "Avg ms", "p95", "p99", "Max", "Err %", "KB"]] + [[r["label"], r["n"], f"{r['avg']:.0f}", f"{r['p95']:.0f}", f"{r['p99']:.0f}", f"{r['mx']:.0f}", f"{r['err']:.2f}", f"{r['kb']:.1f}"] for r in eprows]
E.append(tbl(data, [5.4 * cm, 1.4 * cm, 1.7 * cm, 1.7 * cm, 1.7 * cm, 1.8 * cm, 1.5 * cm, 1.5 * cm], fs=7.5)); E.append(PageBreak())
E.append(img(c["heat"], 15.5)); E.append(img(c["mix"], 15.5)); E.append(PageBreak())

# findings
f = json.load(open(os.path.join(RUN, "findings.json"))) if os.path.exists(os.path.join(RUN, "findings.json")) else []
E.append(Paragraph("7. Findings and how optimised the system is", H2))
rows = [["#", "Area", "Finding", "Impact", "Recommendation"]]
sev_col = {"High": RED, "Medium": AMBER, "Low": GREEN, "Good": GREEN}
for i, x in enumerate(f, 1):
    rows.append([i, Paragraph(x["area"], SM), Paragraph(x["finding"], SM), Paragraph(f"<font color='{sev_col.get(x['sev'], DARK)}'><b>{x['sev']}</b></font>", SM), Paragraph(x["fix"], SM)])
E.append(tbl(rows, [.6 * cm, 2.2 * cm, 6.2 * cm, 1.5 * cm, 7.1 * cm], fs=7.5))
E.append(Spacer(1, 8))
E.append(Paragraph("8. What was NOT covered", H2))
for l in ["Logged-in and write flows (place order, payment, OTP login, rider/restaurant live tracking) - they need real tokens and would create orders/SMS cost on production. Test them on a staging copy.",
          "Socket.IO / live-tracking connections (WebSocket load) - 1000 users watching live orders is a different load shape.",
          "Mobile network latency: the test PC is on one internet line; real users add their own latency.",
          "Long soak test (hours) and spike tests beyond 1000 users."]:
    E.append(Paragraph("&bull; " + l, B))
doc.build(E)
print("pdf ok", OUTPDF)
