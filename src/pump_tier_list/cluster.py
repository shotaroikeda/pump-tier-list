"""Spherical K-Means player similarity clustering on L2-normalized chart vectors."""

from __future__ import annotations

from collections import defaultdict
from typing import Optional

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.cluster import KMeans
from sklearn.preprocessing import normalize


def _collect_my_scores(conn, my_player_id: Optional[str]) -> dict[str, float]:
    """Build combined chart_no -> best chart_pumbility map for the logged-in user."""
    my_map: dict[str, float] = {}

    for row in conn.execute(
        "SELECT chart_no, chart_pumbility FROM my_best_scores WHERE is_pass = 1 AND chart_no IS NOT NULL"
    ).fetchall():
        cno = row["chart_no"]
        val = float(row["chart_pumbility"])
        if val > my_map.get(cno, -1.0):
            my_map[cno] = val

    for row in conn.execute(
        "SELECT chart_no, pumbility FROM my_pumbility_entries WHERE chart_no IS NOT NULL"
    ).fetchall():
        cno = row["chart_no"]
        val = float(row["pumbility"])
        if val > my_map.get(cno, -1.0):
            my_map[cno] = val

    if my_player_id:
        for row in conn.execute(
            "SELECT chart_no, chart_pumbility FROM scores WHERE player_id = ?",
            (my_player_id,),
        ).fetchall():
            cno = row["chart_no"]
            val = float(row["chart_pumbility"])
            if val > my_map.get(cno, -1.0):
                my_map[cno] = val

    return my_map


def _collect_my_global_scores(conn, my_player_id: Optional[str]) -> dict[str, float]:
    """Return ME's scores present on global Top-300 leaderboards (apples-to-apples density)."""
    if not my_player_id:
        return {}
    return {
        row["chart_no"]: float(row["chart_pumbility"])
        for row in conn.execute(
            "SELECT chart_no, chart_pumbility FROM scores WHERE player_id = ?",
            (my_player_id,),
        ).fetchall()
    }


def _collect_my_top50(conn, fallback_scores: dict[str, float]) -> set[str]:
    rows = conn.execute(
        "SELECT chart_no FROM my_pumbility_entries WHERE mode = 'all' AND chart_no IS NOT NULL"
    ).fetchall()
    if rows:
        return {row["chart_no"] for row in rows}
    return {
        cno for cno, _ in sorted(fallback_scores.items(), key=lambda kv: -kv[1])[:50]
    }


def _collect_peer_meta(conn) -> tuple[dict[str, dict], set[str]]:
    players_meta: dict[str, dict] = {}
    for row in conn.execute(
        "SELECT player_id, leaderboard_rank, leaderboard_pumbility "
        "FROM players WHERE leaderboard_pumbility IS NOT NULL"
    ).fetchall():
        players_meta[row["player_id"]] = {
            "rank": row["leaderboard_rank"],
            "pumbility": float(row["leaderboard_pumbility"]),
        }

    valid_charts = {
        row["chart_no"]
        for row in conn.execute(
            "SELECT chart_no FROM charts WHERE level >= 20 AND chart_type IN ('singles', 'doubles')"
        ).fetchall()
    }
    return (players_meta, valid_charts)


def compute_similar_players(
    conn,
    chart_nos: Optional[list[str]] = None,
    top_n: int = 10,
    min_charts: int = 15,
    n_clusters: int = 20,
) -> dict:
    """Cluster players with Spherical K-Means (missing=0, L2-normalized) and return peers."""
    prof_row = conn.execute("SELECT player_id FROM my_profile WHERE id = 1").fetchone()
    my_player_id = prof_row["player_id"] if prof_row and prof_row["player_id"] else None

    players_meta, valid_charts = _collect_peer_meta(conn)
    if chart_nos is None:
        chart_nos = sorted(valid_charts)
    caller_idx_map = {cno: i for i, cno in enumerate(chart_nos)}

    # Deterministic sorted column order for matrix construction
    matrix_charts = sorted(cno for cno in chart_nos if cno in valid_charts)
    matrix_idx_map = {cno: i for i, cno in enumerate(matrix_charts)}

    my_all_best = _collect_my_scores(conn, my_player_id)
    my_global = {
        cno: val
        for cno, val in _collect_my_global_scores(conn, my_player_id).items()
        if cno in matrix_idx_map
    }
    # Use global Top-300 vector when available so ME has the exact same density/censoring as peers
    my_vec_scores = my_global if len(my_global) >= 10 else {
        cno: val for cno, val in my_all_best.items() if cno in matrix_idx_map
    }
    my_top50_set = _collect_my_top50(conn, my_all_best)

    my_total_pumbility: Optional[float] = None
    if my_player_id and my_player_id in players_meta:
        my_total_pumbility = round(players_meta[my_player_id]["pumbility"], 2)
    else:
        srow = conn.execute(
            "SELECT total_pumbility FROM my_pumbility_summary WHERE mode = 'all'"
        ).fetchone()
        if srow and srow["total_pumbility"] is not None:
            my_total_pumbility = round(float(srow["total_pumbility"]), 2)

    raw_player_scores: dict[str, dict[str, float]] = defaultdict(dict)
    for row in conn.execute(
        """
        SELECT s.player_id, s.chart_no, s.chart_pumbility
        FROM scores s
        JOIN players p ON p.player_id = s.player_id
        WHERE p.leaderboard_pumbility IS NOT NULL
        """
    ).fetchall():
        pid = row["player_id"]
        if pid == my_player_id:
            continue
        cno = row["chart_no"]
        if cno in matrix_idx_map:
            raw_player_scores[pid][cno] = float(row["chart_pumbility"])

    peer_ids = sorted(
        pid for pid, smap in raw_player_scores.items() if len(smap) >= min_charts
    )

    if not peer_ids or not my_vec_scores or not matrix_charts:
        return {
            "my_player_id": my_player_id,
            "my_pumbility": my_total_pumbility,
            "k": 0,
            "my_cluster": None,
            "cluster_size": 0,
            "total_clustered_players": len(peer_ids),
            "player_clusters": {},
            "similar": [],
            "candidates": [],
        }

    # Missing charts are implicitly 0 in CSR matrix; L2 normalization makes K-Means spherical
    all_rows = [my_vec_scores] + [raw_player_scores[pid] for pid in peer_ids]
    row_indices: list[int] = []
    col_indices: list[int] = []
    values: list[float] = []

    for r_idx, smap in enumerate(all_rows):
        for cno, val in smap.items():
            c_idx = matrix_idx_map.get(cno)
            if c_idx is not None and val > 0:
                row_indices.append(r_idx)
                col_indices.append(c_idx)
                values.append(val)

    matrix = csr_matrix(
        (values, (row_indices, col_indices)),
        shape=(len(all_rows), len(matrix_charts)),
        dtype=np.float32,
    )
    normed = normalize(matrix, norm="l2", axis=1)

    k = min(n_clusters, max(2, len(peer_ids) // 25)) if len(peer_ids) >= 2 else 1
    km = KMeans(n_clusters=k, random_state=42, n_init=10)
    labels = km.fit_predict(normed)

    my_cluster = int(labels[0])
    cos_sims = (normed[1:] @ normed[0].T).toarray().ravel()

    cluster_sizes: dict[int, int] = defaultdict(int)
    for lbl in labels[1:]:
        cluster_sizes[int(lbl)] += 1

    player_clusters: dict[str, int] = {
        pid: int(labels[i + 1]) for i, pid in enumerate(peer_ids)
    }

    my_vec_keys = set(my_vec_scores.keys())
    ranked = []
    candidates = []

    for i, pid in enumerate(peer_ids):
        cluster_id = int(labels[i + 1])
        same_cluster = cluster_id == my_cluster
        sim_pct = round(max(0.0, float(cos_sims[i])) * 100.0, 1)
        peer_scores = raw_player_scores[pid]
        peer_top50 = sorted(peer_scores.items(), key=lambda kv: -kv[1])[:50]
        peer_top50_nos = [cno for cno, _ in peer_top50]
        shared_vec = len(my_vec_keys.intersection(peer_scores.keys()))
        shared_top50 = len(my_top50_set.intersection(peer_top50_nos))
        recs = [
            caller_idx_map[cno]
            for cno, val in peer_top50
            if cno in caller_idx_map
            and (cno not in my_top50_set or val > my_all_best.get(cno, 0.0))
        ]
        meta = players_meta[pid]
        pumb = round(meta["pumbility"], 2)
        ranked.append((0 if same_cluster else 1, -sim_pct, pid, {
            "player_id": pid,
            "leaderboard_rank": meta["rank"],
            "leaderboard_pumbility": pumb,
            "cluster_id": cluster_id,
            "same_cluster": same_cluster,
            "similarity": sim_pct,
            "shared_charts": shared_vec,
            "shared_top50": shared_top50,
            "new_chart_count": len(recs),
            "top_recommendations": recs[:5],
        }))
        if sim_pct > 0:
            candidates.append(
                [pid, meta["rank"], pumb, cluster_id, sim_pct, shared_vec, shared_top50, len(recs)]
            )

    ranked.sort(key=lambda item: (item[0], item[1], item[2]))
    candidates.sort(key=lambda c: (0 if c[3] == my_cluster else 1, -c[4], c[0]))

    return {
        "my_player_id": my_player_id,
        "my_pumbility": my_total_pumbility,
        "k": k,
        "my_cluster": my_cluster,
        "cluster_size": cluster_sizes.get(my_cluster, 0),
        "total_clustered_players": len(peer_ids),
        "player_clusters": player_clusters,
        "similar": [item[3] for item in ranked[:top_n]],
        "candidates": candidates,
    }
