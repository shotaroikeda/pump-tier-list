"""K-Means player similarity clustering using TruncatedSVD chart embeddings."""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Optional

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.cluster import KMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import StandardScaler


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


def _collect_peer_meta(conn) -> tuple[dict[str, dict], dict[str, tuple[str, int]]]:
    players_meta: dict[str, dict] = {}
    for row in conn.execute(
        "SELECT player_id, leaderboard_rank, leaderboard_pumbility "
        "FROM players WHERE leaderboard_pumbility IS NOT NULL"
    ).fetchall():
        players_meta[row["player_id"]] = {
            "rank": row["leaderboard_rank"],
            "pumbility": float(row["leaderboard_pumbility"]),
        }

    chart_meta: dict[str, tuple[str, int]] = {}
    for row in conn.execute(
        "SELECT chart_no, chart_type, level FROM charts WHERE level >= 20 AND chart_type IN ('singles', 'doubles')"
    ).fetchall():
        chart_meta[row["chart_no"]] = (row["chart_type"], int(row["level"]))

    return (players_meta, chart_meta)


def _player_stats(scores_map: dict[str, float], chart_meta: dict[str, tuple[str, int]]) -> tuple[float, float]:
    if not scores_map:
        return (0.5, 20.0)
    singles = 0
    total_lvl = 0
    count = 0
    for cno in scores_map:
        meta = chart_meta.get(cno)
        if meta is None:
            continue
        ctype, lvl = meta
        if ctype == "singles":
            singles += 1
        total_lvl += lvl
        count += 1
    if count == 0:
        return (0.5, 20.0)
    return (singles / count, total_lvl / count)


def compute_similar_players(
    conn,
    chart_nos: Optional[list[str]] = None,
    top_n: int = 10,
    min_charts: int = 15,
    n_clusters: int = 20,
) -> dict:
    """Cluster players with K-Means and return the top `top_n` peers most like ME."""
    prof_row = conn.execute("SELECT player_id FROM my_profile WHERE id = 1").fetchone()
    my_player_id = prof_row["player_id"] if prof_row and prof_row["player_id"] else None

    players_meta, chart_meta = _collect_peer_meta(conn)
    if chart_nos is None:
        chart_nos = list(chart_meta.keys())
    chart_idx_map = {cno: i for i, cno in enumerate(chart_nos)}

    my_scores = _collect_my_scores(conn, my_player_id)
    my_total_pumbility: Optional[float] = None
    if my_player_id and my_player_id in players_meta:
        my_total_pumbility = players_meta[my_player_id]["pumbility"]
    else:
        srow = conn.execute(
            "SELECT total_pumbility FROM my_pumbility_summary WHERE mode = 'all'"
        ).fetchone()
        if srow and srow["total_pumbility"] is not None:
            my_total_pumbility = float(srow["total_pumbility"])

    # Pull all scores for ranked players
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
        if cno in chart_idx_map:
            raw_player_scores[pid][cno] = float(row["chart_pumbility"])

    peer_ids = sorted(
        pid for pid, smap in raw_player_scores.items() if len(smap) >= min_charts
    )

    if not peer_ids or not my_scores or not chart_nos:
        return {
            "my_player_id": my_player_id,
            "k": 0,
            "my_cluster": None,
            "cluster_size": 0,
            "total_clustered_players": len(peer_ids),
            "player_clusters": {},
            "similar": [],
        }

    # Row 0 is ME; rows 1..len(peer_ids) are candidate peers
    all_rows = [my_scores] + [raw_player_scores[pid] for pid in peer_ids]
    row_indices: list[int] = []
    col_indices: list[int] = []
    values: list[float] = []

    for r_idx, smap in enumerate(all_rows):
        for cno, val in smap.items():
            c_idx = chart_idx_map.get(cno)
            if c_idx is not None:
                row_indices.append(r_idx)
                col_indices.append(c_idx)
                values.append(val)

    matrix = csr_matrix(
        (values, (row_indices, col_indices)),
        shape=(len(all_rows), len(chart_nos)),
        dtype=np.float32,
    )

    n_components = min(24, matrix.shape[0] - 1, matrix.shape[1] - 1)
    if n_components >= 2:
        svd = TruncatedSVD(n_components=n_components, random_state=42)
        embeddings = svd.fit_transform(matrix)
    else:
        embeddings = matrix.toarray()

    # Combine SVD chart-taste embedding with style/skill summary features
    pumb_fallback = float(np.median([players_meta[pid]["pumbility"] for pid in peer_ids]))
    style_rows = []
    for r_idx, smap in enumerate(all_rows):
        s_ratio, mean_lvl = _player_stats(smap, chart_meta)
        if r_idx == 0:
            pumb = my_total_pumbility if my_total_pumbility is not None else pumb_fallback
        else:
            pumb = players_meta[peer_ids[r_idx - 1]]["pumbility"]
        style_rows.append([s_ratio, mean_lvl, pumb])

    style_scaled = StandardScaler().fit_transform(np.asarray(style_rows, dtype=np.float64))
    emb_scaled = StandardScaler().fit_transform(np.asarray(embeddings, dtype=np.float64))
    # Weight skill tier & mode preference so similar-rating/style players group tightly
    features = np.hstack([emb_scaled, style_scaled * np.array([2.0, 2.0, 3.0])])

    k = min(n_clusters, max(2, len(peer_ids) // 25))
    if len(peer_ids) < 2:
        k = 1
    km = KMeans(n_clusters=k, random_state=42, n_init=10)
    labels = km.fit_predict(features)

    my_cluster = int(labels[0])
    my_vec = features[0]
    my_norm = float(np.linalg.norm(my_vec)) or 1.0

    # Top-50 pools for recommendation counts
    my_top50_set = {
        cno for cno, _ in sorted(my_scores.items(), key=lambda kv: -kv[1])[:50]
    }

    cluster_sizes: dict[int, int] = defaultdict(int)
    for lbl in labels[1:]:
        cluster_sizes[int(lbl)] += 1

    player_clusters: dict[str, int] = {
        pid: int(labels[i + 1]) for i, pid in enumerate(peer_ids)
    }

    candidates = []
    for i, pid in enumerate(peer_ids):
        vec = features[i + 1]
        dist = float(np.linalg.norm(vec - my_vec))
        denom = (float(np.linalg.norm(vec)) or 1.0) * my_norm
        cos_sim = float(np.dot(vec, my_vec) / denom)
        # Smooth 0..100 similarity blending cosine angle and Euclidean proximity
        sim_score = round(100.0 * max(0.0, min(1.0, 0.5 * (cos_sim + 1.0) * math.exp(-dist / 12.0))), 1)
        cluster_id = int(labels[i + 1])
        same_cluster = cluster_id == my_cluster
        candidates.append((0 if same_cluster else 1, dist, pid, cluster_id, same_cluster, sim_score))

    candidates.sort(key=lambda item: (item[0], item[1]))
    chosen = candidates[:top_n]

    similar = []
    for _, _, pid, cluster_id, same_cluster, sim_score in chosen:
        peer_top50 = sorted(raw_player_scores[pid].items(), key=lambda kv: -kv[1])[:50]
        peer_top50_nos = [cno for cno, _ in peer_top50]
        shared = len(my_top50_set.intersection(peer_top50_nos))
        recs = [
            chart_idx_map[cno]
            for cno, val in peer_top50
            if cno not in my_top50_set or val > my_scores.get(cno, 0.0)
        ]
        meta = players_meta[pid]
        similar.append(
            {
                "player_id": pid,
                "leaderboard_rank": meta["rank"],
                "leaderboard_pumbility": round(meta["pumbility"], 2),
                "cluster_id": cluster_id,
                "same_cluster": same_cluster,
                "similarity": sim_score,
                "shared_charts": shared,
                "new_chart_count": len(recs),
                "top_recommendations": recs[:5],
            }
        )

    return {
        "my_player_id": my_player_id,
        "k": k,
        "my_cluster": my_cluster,
        "cluster_size": cluster_sizes.get(my_cluster, 0),
        "total_clustered_players": len(peer_ids),
        "player_clusters": player_clusters,
        "similar": similar,
    }
