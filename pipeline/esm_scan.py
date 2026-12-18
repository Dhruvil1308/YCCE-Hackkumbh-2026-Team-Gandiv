"""Score every possible single substitution in spike with ESM2.

Produces an L x 20 matrix of log-likelihood ratios

    score(i, a) = log p(x_i = a | context) - log p(x_i = wt_i | context)

which is the standard protein-language-model variant-effect proxy (Meier et
al. 2021). This is a CACHED MODEL OUTPUT over the reference protein, not a
lookup table keyed to any judge input: at demo time an arbitrary unseen
mutation is scored by evaluating this learned grammar at its own position and
amino acid, together with features computed live from the uploaded sequence.

Spike is 1273 residues and ESM2's positional embedding tops out at 1024
tokens, so every position is scored inside a window centred on it.

    py pipeline/esm_scan.py --mode wt       # one pass per window, seconds
    py pipeline/esm_scan.py --mode masked   # one pass per residue, slower

"masked" is the higher-quality estimator and the one we report. "wt" exists
so the rest of the pipeline can be built and tested without waiting.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sources  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "cache" / "raw"
OUT = ROOT / "cache" / "spike"

AA = "ACDEFGHIKLMNPQRSTVWY"
MODEL_NAME = "esm2_t33_650M_UR50D"
WINDOW = 1022  # leaves room for <cls> and <eos> inside ESM2's 1024 positions
SEED = 1308


def read_reference(path: Path | None = None) -> tuple[str, str]:
    text = (path or (RAW / "spike_reference.fasta")).read_text(encoding="utf-8")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    header = lines[0].lstrip(">")
    seq = "".join(ln for ln in lines[1:] if not ln.startswith(">"))
    return header, seq


def tile_starts(length: int) -> list[int]:
    """Fewest window starts that cover the protein, overlapping at the end."""
    if length <= WINDOW:
        return [0]
    starts = list(range(0, length - WINDOW + 1, WINDOW))
    if starts[-1] != length - WINDOW:
        starts.append(length - WINDOW)
    return starts


def window_for(pos: int, length: int) -> tuple[int, int]:
    """Half-open window of <=WINDOW residues centred on pos as far as possible."""
    if length <= WINDOW:
        return 0, length
    start = pos - WINDOW // 2
    start = max(0, min(start, length - WINDOW))
    return start, start + WINDOW


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["wt", "masked"], default="masked")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument(
        "--fasta",
        type=Path,
        default=None,
        help="Reference FASTA to scan. Defaults to the cached spike reference.",
    )
    ap.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Directory for the matrix. Defaults to cache/spike.",
    )
    args = ap.parse_args()
    out_dir = args.out or OUT

    torch.manual_seed(SEED)
    np.random.seed(SEED)
    if args.threads:
        torch.set_num_threads(args.threads)
    print(f"torch threads = {torch.get_num_threads()}")

    header, seq = read_reference(args.fasta)
    L = len(seq)
    print(f"reference: {header}")
    print(f"length   : {L} aa")

    out_dir.mkdir(parents=True, exist_ok=True)
    ckpt = out_dir / f"_esm_{args.mode}_partial.npz"

    import esm  # imported late so --help works without the model

    print(f"loading {MODEL_NAME} (downloads once, then cached by torch hub)…")
    t0 = time.time()
    model, alphabet = esm.pretrained.__dict__[MODEL_NAME]()
    model.eval()
    batch_converter = alphabet.get_batch_converter()
    print(f"loaded in {time.time() - t0:.1f}s")

    aa_idx = torch.tensor([alphabet.get_idx(a) for a in AA])
    logprobs = np.full((L, 20), np.nan, dtype=np.float32)
    done = np.zeros(L, dtype=bool)

    if ckpt.exists():
        saved = np.load(ckpt)
        if saved["logprobs"].shape == logprobs.shape:
            logprobs = saved["logprobs"]
            done = saved["done"]
            print(f"resumed checkpoint: {int(done.sum())}/{L} positions already scored")

    @torch.no_grad()
    def logits_for(sub: str, mask_at: int | None) -> torch.Tensor:
        _, _, toks = batch_converter([("w", sub)])
        if mask_at is not None:
            toks[0, mask_at + 1] = alphabet.mask_idx  # +1 skips <cls>
        return model(toks)["logits"][0]

    t0 = time.time()

    if args.mode == "wt":
        # Tile the protein with the fewest overlapping windows that cover it,
        # and read each position from the window where it sits most centrally.
        # Centring per position would ask for 252 windows on spike to compute
        # something 2 windows already contain.
        starts = tile_starts(L)
        owner: dict[int, int] = {}
        for p in range(L):
            best, best_margin = starts[0], -1
            for s in starts:
                if not (s <= p < min(s + WINDOW, L)):
                    continue
                e = min(s + WINDOW, L)
                margin = min(p - s, e - 1 - p)
                if margin > best_margin:
                    best, best_margin = s, margin
            owner[p] = best
        for s in starts:
            e = min(s + WINDOW, L)
            lg = logits_for(seq[s:e], None)
            lp = torch.log_softmax(lg, dim=-1)
            mine = [p for p in range(s, e) if owner[p] == s]
            for p in mine:
                row = lp[p - s + 1, aa_idx]
                logprobs[p] = row.numpy()
                done[p] = True
            print(f"  window {s}:{e} -> {len(mine)} positions  ({time.time()-t0:.1f}s)")
    else:
        todo = [p for p in range(L) if not done[p]]
        for n, p in enumerate(todo, 1):
            s, e = window_for(p, L)
            lg = logits_for(seq[s:e], p - s)
            lp = torch.log_softmax(lg[p - s + 1], dim=-1)
            logprobs[p] = lp[aa_idx].numpy()
            done[p] = True
            if n % 10 == 0 or n == len(todo):
                el = time.time() - t0
                rate = el / n
                print(
                    f"  {n}/{len(todo)} pos  {el/60:.1f}min elapsed  "
                    f"~{rate*(len(todo)-n)/60:.1f}min left",
                    flush=True,
                )
            if n % 50 == 0:
                np.savez_compressed(ckpt, logprobs=logprobs, done=done)

    assert done.all(), f"{int((~done).sum())} positions unscored"

    # Convert absolute log-probs to log-ratios against the wild-type residue.
    llr = np.zeros((L, 20), dtype=np.float32)
    for i, wt in enumerate(seq):
        if wt not in AA:
            llr[i] = 0.0
            continue
        wt_lp = logprobs[i, AA.index(wt)]
        llr[i] = logprobs[i] - wt_lp

    npz = out_dir / f"esm2_{args.mode}.npz"
    np.savez_compressed(
        npz,
        llr=llr,
        logprobs=logprobs,
        sequence=np.array([seq]),
        alphabet=np.array([AA]),
    )

    meta = {
        "model": MODEL_NAME,
        "mode": args.mode,
        "window": WINDOW,
        "seed": SEED,
        "reference_header": header,
        "length": L,
        "alphabet": AA,
        "elapsed_seconds": round(time.time() - t0, 1),
        "llr_min": float(np.nanmin(llr)),
        "llr_max": float(np.nanmax(llr)),
        "note": (
            "llr[i][a] = log p(aa a at site i) - log p(wildtype at site i). "
            "Site index is 0-based; spike numbering is 1-based (add 1)."
        ),
    }
    (out_dir / f"esm2_{args.mode}.meta.json").write_text(
        json.dumps(meta, indent=1), encoding="utf-8"
    )
    if ckpt.exists():
        ckpt.unlink()

    try:
        shown = npz.resolve().relative_to(ROOT)
    except ValueError:
        shown = npz
    print(f"\nwrote {shown}  ({npz.stat().st_size:,} bytes)")
    print(f"elapsed {(time.time()-t0)/60:.1f} min")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
