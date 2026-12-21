// Painel semanal do blog (Marketing > Blog).
// Leitura no navegador com a sessao do usuario; RLS libera so equipe aprovada.
(function (root) {
  'use strict';

  var EMPTY_MSG = 'As estatísticas do blog chegam toda segunda-feira.';

  function escapeHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function asObject(v) {
    if (!v) return {};
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { return {}; }
    }
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }

  function asArray(v) {
    if (!v) return [];
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { return []; }
    }
    return Array.isArray(v) ? v : [];
  }

  function num(v) {
    var n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function hasNum(v) {
    return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  }

  function fmtInt(v) {
    return Math.round(num(v)).toLocaleString('pt-BR');
  }

  function fmtDec(v, digits) {
    if (!hasNum(v)) return '—';
    return Number(v).toLocaleString('pt-BR', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function ctrValue(ctr, clicks, impressions) {
    if (hasNum(ctr)) {
      var n = Number(ctr);
      return n > 0 && n <= 1 ? n * 100 : n;
    }
    var impr = num(impressions);
    if (!impr) return null;
    return (num(clicks) / impr) * 100;
  }

  function fmtCtr(ctr, clicks, impressions) {
    var v = ctrValue(ctr, clicks, impressions);
    if (v === null) return '—';
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
  }

  function fmtDate(d) {
    if (!d) return '—';
    var parts = String(d).slice(0, 10).split('-');
    if (parts.length !== 3) return escapeHtml(d);
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function isMissingTable(error) {
    if (!error) return false;
    var code = String(error.code || '');
    var msg = String(error.message || error.msg || '');
    return code === 'PGRST205' || code === '42P01'
      || /blog_weekly_stats/i.test(msg)
      || /could not find the table/i.test(msg)
      || /does not exist/i.test(msg);
  }

  function sortWeeks(rows) {
    return (rows || []).slice().sort(function (a, b) {
      return String(a.week_start || '').localeCompare(String(b.week_start || ''));
    });
  }

  function latestWeek(rows) {
    var sorted = sortWeeks(rows);
    return sorted.length ? sorted[sorted.length - 1] : null;
  }

  function trendWeeks(rows, limit) {
    var sorted = sortWeeks(rows);
    var n = limit || 12;
    return sorted.slice(Math.max(0, sorted.length - n));
  }

  function emptyHtml() {
    return '<div class="kw-section" id="blog-weekly-stats-panel">'
      + '<div class="kw-header"><span class="leads-title">📊 Estatísticas semanais do blog</span></div>'
      + '<div class="empty" id="blog-weekly-empty">' + EMPTY_MSG + '</div>'
      + '</div>';
  }

  function kpi(label, value, sub) {
    return '<div class="kpi-card"><div class="kpi-label">' + label + '</div>'
      + '<div class="kpi-value">' + value + '</div>'
      + (sub ? '<div class="kpi-sub">' + sub + '</div>' : '')
      + '</div>';
  }

  function postRows(posts) {
    if (!posts.length) {
      return '<tr><td colspan="7" style="color:var(--muted)">Nenhum post nesta semana.</td></tr>';
    }
    return posts.map(function (p) {
      p = p || {};
      var title = escapeHtml(p.title || 'Sem título');
      var url = String(p.url || '');
      var titleHtml = url
        ? '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" style="color:var(--navy);font-weight:600;text-decoration:none">' + title + '</a>'
        : title;
      return '<tr>'
        + '<td>' + titleHtml + '</td>'
        + '<td>' + fmtInt(p.clicks_7d) + '</td>'
        + '<td>' + fmtInt(p.impressions_7d) + '</td>'
        + '<td>' + fmtCtr(p.ctr_7d, p.clicks_7d, p.impressions_7d) + '</td>'
        + '<td>' + fmtDec(p.position_7d, 1) + '</td>'
        + '<td>' + fmtInt(p.clicks_28d) + '</td>'
        + '<td>' + fmtInt(p.impressions_28d) + '</td>'
        + '</tr>';
    }).join('');
  }

  function queryRows(queries) {
    if (!queries.length) {
      return '<tr><td colspan="4" style="color:var(--muted)">Nenhuma consulta nesta semana.</td></tr>';
    }
    return queries.map(function (q) {
      q = q || {};
      return '<tr>'
        + '<td>' + escapeHtml(q.query || '—') + '</td>'
        + '<td>' + fmtInt(q.clicks) + '</td>'
        + '<td>' + fmtInt(q.impressions) + '</td>'
        + '<td>' + fmtDec(q.position, 1) + '</td>'
        + '</tr>';
    }).join('');
  }

  function trendHtml(rows) {
    var weeks = trendWeeks(rows, 12);
    if (!weeks.length) return '';
    var max = 0;
    weeks.forEach(function (w) {
      var c = num(asObject(w.totals).clicks_7d);
      if (c > max) max = c;
    });
    var bars = weeks.map(function (w) {
      var clicks = num(asObject(w.totals).clicks_7d);
      var h = max > 0 ? Math.max(6, Math.round((clicks / max) * 72)) : 6;
      var label = fmtDate(w.week_start);
      return '<div class="blog-stats-bar-col" title="' + escapeHtml(label + ': ' + clicks + ' cliques') + '">'
        + '<div class="blog-stats-bar" style="height:' + h + 'px"></div>'
        + '<div class="blog-stats-bar-label">' + escapeHtml(label.slice(0, 5)) + '</div>'
        + '</div>';
    }).join('');
    return '<div class="blog-stats-trend-wrap">'
      + '<div class="chart-title" style="padding:14px 16px 0">Cliques por semana (7 dias)</div>'
      + '<div class="blog-stats-trend" id="blog-weekly-trend">' + bars + '</div>'
      + '</div>';
  }

  function render(rows) {
    var list = Array.isArray(rows) ? rows.filter(Boolean) : [];
    if (!list.length) return emptyHtml();
    var latest = latestWeek(list);
    var totals = asObject(latest.totals);
    var posts = asArray(latest.posts);
    var queries = asArray(latest.top_queries);
    var generated = latest.generated_at
      ? new Date(latest.generated_at).toLocaleString('pt-BR')
      : '—';
    var source = escapeHtml(latest.source || 'SEO FineTouch');
    var notes = latest.notes ? '<div class="blog-stats-notes">' + escapeHtml(latest.notes) + '</div>' : '';

    return '<div class="kw-section" id="blog-weekly-stats-panel">'
      + '<div class="kw-header">'
      + '<span class="leads-title">📊 Estatísticas semanais do blog</span>'
      + '<span class="blog-stats-meta">Semana de ' + fmtDate(latest.week_start)
      + ' · ' + source + ' · ' + escapeHtml(generated) + '</span>'
      + '</div>'
      + '<div class="kpi-row blog-stats-kpis">'
      + kpi('Posts publicados', fmtInt(totals.posts_published), 'nesta semana')
      + kpi('Leads do blog', fmtInt(totals.leads_from_blog), 'nesta semana')
      + kpi('Cliques 7 dias', fmtInt(totals.clicks_7d), fmtInt(totals.impressions_7d) + ' impressões')
      + kpi('Cliques 28 dias', fmtInt(totals.clicks_28d), fmtInt(totals.impressions_28d) + ' impressões')
      + kpi('CTR 7 dias', fmtCtr(totals.ctr_7d, totals.clicks_7d, totals.impressions_7d), 'Search Console')
      + kpi('Posição 7 dias', fmtDec(totals.position_7d, 1), 'média')
      + kpi('CTR 28 dias', fmtCtr(totals.ctr_28d, totals.clicks_28d, totals.impressions_28d), 'Search Console')
      + kpi('Posição 28 dias', fmtDec(totals.position_28d, 1), 'média')
      + '</div>'
      + trendHtml(list)
      + '<div class="blog-stats-block">'
      + '<div class="chart-title" style="padding:4px 16px 8px">Por post</div>'
      + '<div class="tbl-wrap"><table class="ct-table" id="blog-weekly-posts"><thead><tr>'
      + '<th>Post</th><th>Cliques 7d</th><th>Impr. 7d</th><th>CTR 7d</th><th>Pos. 7d</th>'
      + '<th>Cliques 28d</th><th>Impr. 28d</th>'
      + '</tr></thead><tbody>' + postRows(posts) + '</tbody></table></div>'
      + '</div>'
      + '<div class="blog-stats-block">'
      + '<div class="chart-title" style="padding:4px 16px 8px">Principais consultas</div>'
      + '<div class="tbl-wrap"><table class="ct-table" id="blog-weekly-queries"><thead><tr>'
      + '<th>Consulta</th><th>Cliques</th><th>Impressões</th><th>Posição</th>'
      + '</tr></thead><tbody>' + queryRows(queries) + '</tbody></table></div>'
      + '</div>'
      + notes
      + '</div>';
  }

  var api = {
    EMPTY_MSG: EMPTY_MSG,
    escapeHtml: escapeHtml,
    asObject: asObject,
    asArray: asArray,
    isMissingTable: isMissingTable,
    latestWeek: latestWeek,
    trendWeeks: trendWeeks,
    render: render,
    emptyHtml: emptyHtml,
  };

  root.BlogWeeklyStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
