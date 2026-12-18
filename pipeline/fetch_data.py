"""Download every raw input the PathoShield model needs, and record provenance.

Run once before the demo. Everything lands in cache/raw/ and is recorded in
cache/raw/MANIFEST.json with a SHA-256 and byte size, so EVAL_REPORT.md can
cite exact dataset versions and judges can verify the bytes we actually used.

    py pipeline/fetch_data.py

Network is required here and ONLY here. Scoring, evaluation and the live demo
run entirely from the cached artifacts.
"""

from __future__ import annotations

import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "cache" / "raw"


def get(url: str, *, tries: int = 3, timeout: int = 180) -> bytes:
    """Fetch a URL with a generic client identity and simple backoff."""
    last: Exception | None = None
    for attempt in range(1, tries + 1):
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": sources.USER_AGENT}
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:  # noqa: BLE001 - report and retry
            last = exc
            print(f"    attempt {attempt}/{tries} failed: {exc}")
            if attempt < tries:
                time.sleep(2 * attempt)
    raise RuntimeError(f"could not fetch {url}: {last}")


def fetch_lapis(params: dict[str, str]) -> bytes:
    """Pull date-windowed amino-acid mutation frequencies, spike only.

    The date filter is applied by the server, which is what makes the temporal
    split trustworthy: a post-cutoff genome cannot appear in the pre-cutoff
    response at all.
    """
    query = dict(params)
    query["limit"] = "100000"
    url = f"{sources.LAPIS_BASE}?{urllib.parse.urlencode(query)}"
    payload = json.loads(get(url).decode("utf-8"))
    rows = payload.get("data", [])
    spike = [r for r in rows if r.get("sequenceName") == sources.SPIKE_GENE]
    out = {
        "window": params,
        "gene": sources.SPIKE_GENE,
        "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "lapis_info": payload.get("info", {}),
        "total_rows_all_genes": len(rows),
        "spike_rows": len(spike),
        "data": spike,
    }
    return json.dumps(out, indent=1, sort_keys=True).encode("utf-8")


def fetch_hpa() -> bytes:
    """Consensus tissue RNA (nTPM) for the human entry factors we model."""
    tissues = sorted(
        {t for group in sources.HPA_TISSUE_COLUMNS.values() for t in group}
    )
    columns = ["g", "eg"] + [
        "t_RNA_" + t.replace(" ", "_") for t in tissues
    ]
    collected: dict[str, dict] = {}
    for gene in sources.HPA_GENES:
        url = (
            "https://www.proteinatlas.org/api/search_download.php?"
            + urllib.parse.urlencode(
                {
                    "search": gene,
                    "format": "json",
                    "columns": ",".join(columns),
                    "compress": "no",
                }
            )
        )
        rows = json.loads(get(url).decode("utf-8"))
        # The search is fuzzy (ACE2 also returns BACE2); keep the exact symbol.
        exact = [r for r in rows if r.get("Gene") == gene]
        if not exact:
            print(f"    WARNING: no exact HPA row for {gene}")
            continue
        collected[gene] = exact[0]
        print(f"    {gene}: ok")
        time.sleep(0.4)
    out = {
        "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Human Protein Atlas consensus tissue RNA (nTPM)",
        "tissues_requested": tissues,
        "genes": collected,
    }
    return json.dumps(out, indent=1, sort_keys=True).encode("utf-8")


def main() -> int:
    RAW.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {}

    jobs: list[tuple[str, str, object]] = []
    for name, (url, kind) in sources.DOWNLOADS.items():
        jobs.append((name, kind, url))
    for name, params in sources.LAPIS_WINDOWS.items():
        jobs.append((name, "lapis", params))
    jobs.append(("hpa_receptor_expression.json", "hpa", None))

    for name, kind, spec in jobs:
        dest = RAW / name
        print(f"[fetch] {name}")
        if kind == "lapis":
            assert isinstance(spec, dict)
            blob = fetch_lapis(spec)
        elif kind == "hpa":
            blob = fetch_hpa()
        else:
            assert isinstance(spec, str)
            blob = get(spec)
            if blob.startswith(b"version https://git-lfs"):
                raise RuntimeError(
                    f"{name} came back as a Git-LFS pointer, not the file. "
                    "Use the media.githubusercontent.com host for this path."
                )
        dest.write_bytes(blob)
        digest = hashlib.sha256(blob).hexdigest()
        manifest[name] = {
            "bytes": len(blob),
            "sha256": digest,
            "kind": kind,
            "source": spec if isinstance(spec, str) else (spec or "see sources.py"),
            "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        print(f"    {len(blob):,} bytes  sha256={digest[:16]}…")

    manifest_path = RAW / "MANIFEST.json"
    manifest_path.write_text(
        json.dumps(
            {
                "cutoff": sources.CUTOFF,
                "train_window": [sources.TRAIN_FROM, sources.TRAIN_TO],
                "holdout_window": [sources.HOLDOUT_FROM, sources.HOLDOUT_TO],
                "files": manifest,
            },
            indent=1,
            sort_keys=True,
        ),
        encoding="utf-8",
    )
    # cache/raw/ is git-ignored (the downloads are re-fetchable), but the record
    # of exactly which bytes were used must be committed so the evaluation report
    # can cite sizes and checksums that a reviewer can verify.
    tracked = ROOT / "cache" / "spike" / "data_manifest.json"
    tracked.parent.mkdir(parents=True, exist_ok=True)
    tracked.write_text(manifest_path.read_text(encoding="utf-8"), encoding="utf-8")
    print(f"\nWrote {manifest_path.relative_to(ROOT)} and {tracked.relative_to(ROOT)} "
          f"with {len(manifest)} entries.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
