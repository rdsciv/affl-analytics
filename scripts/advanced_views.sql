CREATE VIEW IF NOT EXISTS v_player_pbp_season AS
SELECT season, gsis_id,
       SUM(cpoe * cpoe_n) / NULLIF(SUM(cpoe_n), 0) AS cpoe,
       SUM(pass_air_yards) / NULLIF(SUM(pass_attempts), 0) AS adot,
       SUM(pass_success + rush_success + rec_success) /
         NULLIF(SUM(pass_success_n + rush_success_n + rec_success_n), 0) AS success_rate,
       SUM(pass_xtd + rush_xtd + rec_xtd) AS xtd,
       SUM(pass_td + rush_td + rec_td - pass_xtd - rush_xtd - rec_xtd) AS td_luck,
       SUM(pass_epa + rush_epa + rec_epa) AS epa,
       SUM(targets) AS targets, SUM(receptions) AS receptions
FROM fact_pbp_agg GROUP BY season, gsis_id;

CREATE VIEW IF NOT EXISTS v_skill_radar AS
SELECT r.season, r.team_id,
       SUM(n.pass_yards) AS pass_yards, SUM(n.pass_tds) AS pass_tds,
       SUM(n.completions) AS completions, SUM(n.attempts) AS attempts,
       SUM(n.rush_yards) AS rush_yards, SUM(n.rush_tds) AS rush_tds,
       SUM(n.carries) AS carries, SUM(n.rec_yards) AS rec_yards,
       SUM(n.rec_tds) AS rec_tds, SUM(n.receptions) AS receptions,
       SUM(n.epa) AS box_epa,
       SUM(a.pass_epa + a.rush_epa + a.rec_epa) AS pbp_epa,
       SUM(a.cpoe * a.cpoe_n) AS cpoe_sum, SUM(a.cpoe_n) AS cpoe_n,
       SUM(a.pass_success + a.rush_success + a.rec_success) AS success_n,
       SUM(a.pass_success_n + a.rush_success_n + a.rec_success_n) AS success_d,
       SUM(a.pass_xtd + a.rush_xtd + a.rec_xtd) AS xtd,
       SUM(a.pass_td + a.rush_td + a.rec_td) AS pbp_td
FROM fact_roster_week r
JOIN dim_player p ON p.player_id = r.player_id
JOIN fact_nfl_week n ON n.season = r.season AND n.week = r.week AND n.gsis_id = p.gsis_id
LEFT JOIN fact_pbp_agg a ON a.season = r.season AND a.week = r.week AND a.gsis_id = p.gsis_id
WHERE r.started = 1
GROUP BY r.season, r.team_id;
