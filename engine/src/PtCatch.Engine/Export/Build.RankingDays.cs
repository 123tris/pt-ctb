using System;
using System.Collections.Generic;
using System.Linq;
using PtCatch.Engine.Js;

namespace PtCatch.Engine.Export;

/// <summary>A player of the country as the ranking days read them: the bot's copy of their osu! profile.</summary>
/// <param name="Stamped">When something on the profile last changed (profile_updated), null when it never came from osu!.</param>
public sealed record RankedPlayer(int Id, string Name, string Stamped, double? Pp, double? CountryRank)
{
    /// <summary>The UTC day of the stamp, or null without one.</summary>
    public string Day => Stamped is { Length: >= 10 } s && char.IsAsciiDigit(s[0]) && char.IsAsciiDigit(s[1]) && char.IsAsciiDigit(s[2]) &&
        char.IsAsciiDigit(s[3]) && s[4] == '-' && char.IsAsciiDigit(s[5]) && char.IsAsciiDigit(s[6]) && s[7] == '-' &&
        char.IsAsciiDigit(s[8]) && char.IsAsciiDigit(s[9]) ? s[..10] : null;
}

public sealed partial class Build
{
    /// <summary>The first day the export adds to the ranking history (ranking-days.mjs RANKING_FROM).</summary>
    public const string RankingFrom = "2026-12-17";
    private const int RankingPlaces = 10;

    private JsNode rankingDaysRecord;
    private JsNode rankingDaysFile;

    private sealed record RankingRow(int Id, string Name, double Pp);

    /// <summary>
    /// The ranking history's days from <see cref="RankingFrom"/> on: the country's top 10 as osu! ranked it, one a day
    /// (tools/lib/ranking-days.mjs, which says how a day is decided). Runs after <see cref="BuildHistory"/>.
    /// </summary>
    private void BuildRankingDays()
    {
        var players = people.Select(p => new RankedPlayer(p.Id, p.Name, p.Raw?.ProfileUpdated, p.Raw?.PpRaw, p.Raw?.PpCountryRank)).ToList();
        (rankingDaysRecord, rankingDaysFile) = RankingDays(previous["rankingDays"], players, hidden, historyFile, JsDate.UtcDay(now));
    }

    /// <summary>
    /// ranking-days.mjs rankingDays(): the record after this export, kept in the state, and ranking-days.json made from it
    /// (null while there are no days).
    /// </summary>
    public static (JsNode Record, JsNode File) RankingDays(JsNode kept, IReadOnlyList<RankedPlayer> people, IReadOnlySet<int> hidden, JsNode history, string today)
    {
        var days = new List<JsNode>(kept["days"].Items);
        var names = JsNode.Object();
        foreach (var (id, had) in kept["names"].Props)
        {
            names.Set(id, had);
        }

        void Put(string day, string status, List<RankingRow> rows)
        {
            var entry = JsNode.ArrayOf(JsNode.Str(day), JsNode.Str(status),
                ArrayOf(rows.Select(r => JsNode.ArrayOf(JsNode.Num(r.Id), JsNode.Num(JsMath.Round(r.Pp))))));
            var at = days.FindIndex(d => string.CompareOrdinal(d[0].Text, day) >= 0);
            if (at < 0)
            {
                days.Add(entry);
            }
            else if (days[at][0].Text == day)
            {
                days[at] = entry;
            }
            else
            {
                days.Insert(at, entry);
            }
            foreach (var r in rows)
            {
                var key = r.Id.ToString();
                var had = names[key].Items;
                var last = had.Count > 0 ? had[^1] : null;
                if (last != null && (last[1].Text == r.Name || string.CompareOrdinal(last[0].Text, day) > 0))
                {
                    continue;
                }
                // A second name on one day replaces the first.
                var before = last != null && last[0].Text == day ? had.Take(had.Count - 1) : had;
                names.Set(key, ArrayOf(before.Append(JsNode.ArrayOf(JsNode.Str(day), JsNode.Str(r.Name)))));
            }
        }

        if (ReadRanking(people, today) is var (readOn, read) && read != null && string.CompareOrdinal(readOn, RankingFrom) >= 0)
        {
            Put(readOn, "c", read);
        }
        var recorded = history["days"].Items;
        for (var i = 0; i < recorded.Count; i++)
        {
            var day = recorded[i].Text;
            if (string.CompareOrdinal(day, RankingFrom) < 0 || string.CompareOrdinal(day, today) >= 0 || days.Any(d => d[0].Text == day))
            {
                continue;
            }
            if (RankingByPp(people, history["series"], i) is { } rows)
            {
                Put(day, "e", rows);
            }
        }

        var record = JsNode.Object().Set("days", ArrayOf(days)).Set("names", names);
        if (days.Count == 0)
        {
            return (record, null);
        }
        var shown = JsNode.Object();
        foreach (var (id, had) in names.Props)
        {
            if (!hidden.Contains(int.Parse(id)))
            {
                shown.Set(id, had);
            }
        }
        var file = JsNode.Object()
            .Set("days", ArrayOf(days.Select(d => JsNode.ArrayOf(d[0], d[1], ArrayOf(d[2].Items.Select(row =>
                hidden.Contains((int)row[0].Number) ? JsNode.ArrayOf(JsNode.Num(0), row[1]) : row))))))
            .Set("names", shown);
        return (record, file);
    }

    /// <summary>The ranking as last read and the UTC day that was (readRanking); no rows when it isn't complete.</summary>
    private static (string Day, List<RankingRow> Rows) ReadRanking(IReadOnlyList<RankedPlayer> people, string today)
    {
        // Only profiles that came from osu! itself: a player without a stamp has the pp of an old file or the monthly dump.
        var live = people.Where(p => p.Day != null).ToList();
        string day = null;
        foreach (var p in live)
        {
            if (string.CompareOrdinal(p.Day, day) > 0 && string.CompareOrdinal(p.Day, today) <= 0)
            {
                day = p.Day;
            }
        }
        if (day == null)
        {
            return (null, null);
        }
        var rows = new List<RankingRow>(RankingPlaces);
        for (var place = 1; place <= RankingPlaces; place++)
        {
            var held = live.Where(p => p.CountryRank == place).ToList();
            if (held.Count != 1 || !(held[0].Pp > 0) || (rows.Count > 0 && held[0].Pp > rows[^1].Pp))
            {
                return (day, null);
            }
            rows.Add(new RankingRow(held[0].Id, held[0].Name, held[0].Pp.Value));
        }
        return (day, rows);
    }

    /// <summary>
    /// The ten with the most official pp on history.json's day <paramref name="index"/>; null when fewer had any, or
    /// nobody's was another than before.
    /// </summary>
    private static List<RankingRow> RankingByPp(IReadOnlyList<RankedPlayer> people, JsNode series, int index)
    {
        var rows = new List<RankingRow>();
        var changed = false;
        foreach (var p in people)
        {
            if (p.Day == null)
            {
                continue;
            }
            var pp = double.NaN;
            foreach (var point in series[p.Id.ToString()].Items)
            {
                if (point[0].Number > index)
                {
                    break;
                }
                var next = point[3].Number;
                changed |= point[0].Number == index && pp > 0 && next > 0 && next != pp;
                pp = next;
            }
            if (pp > 0)
            {
                rows.Add(new RankingRow(p.Id, p.Name, pp));
            }
        }
        return !changed || rows.Count < RankingPlaces ? null : rows.OrderByDescending(r => r.Pp).ThenBy(r => r.Id).Take(RankingPlaces).ToList();
    }
}
