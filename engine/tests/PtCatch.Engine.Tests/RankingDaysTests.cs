using System;
using System.Collections.Generic;
using System.Linq;
using PtCatch.Engine.Export;
using PtCatch.Engine.Js;
using Xunit;

namespace PtCatch.Engine.Tests;

/// <summary>
/// ranking-days.json (Export/Build.RankingDays.cs, the port of tools/lib/ranking-days.mjs): the cases, data and expected
/// values of ranking-days.test.mjs.
/// </summary>
public sealed class RankingDaysTests
{
    private const string Old = "2026-12-01T05:00:00Z";
    private static readonly HashSet<int> Nobody = new();
    private static readonly JsNode NoHistory = JsNode.Parse("""{"days":[],"series":{}}""");

    /// <summary>Players 1 to 12 in the order of their rank, with 5000, 4900, … pp; the last one stamped at <paramref name="at"/>.</summary>
    private static RankedPlayer[] Country(string at = Old) =>
        Enumerable.Range(1, 12).Select(i => new RankedPlayer(i, $"P{i}", i == 12 ? at : Old, 5100 - i * 100, i)).ToArray();

    private static RankedPlayer[] With(RankedPlayer[] people, int id, Func<RankedPlayer, RankedPlayer> change) =>
        people.Select(p => p.Id == id ? change(p) : p).ToArray();

    private static (JsNode Record, JsNode File) Run(RankedPlayer[] people, string today, JsNode kept = null, JsNode history = null, HashSet<int> hidden = null) =>
        Build.RankingDays(kept ?? JsNode.Undefined, people, hidden ?? Nobody, history ?? NoHistory, today);

    private static string Days(JsNode file) => string.Join(" ", file["days"].Items.Select(d => d[0].Text + d[1].Text));

    private static string Ids(JsNode file, int day) => string.Join(",", file["days"][day][2].Items.Select(r => r[0].Number));

    [Fact]
    public void TheNewestStampInTheCountryDatesTheReading()
    {
        var (record, file) = Run(Country("2026-12-17T09:30:00.1234567Z"), "2026-12-17");
        Assert.Equal("""[["2026-12-17","c",[[1,5000],[2,4900],[3,4800],[4,4700],[5,4600],[6,4500],[7,4400],[8,4300],[9,4200],[10,4100]]]]""", file["days"].Stringify());
        Assert.Equal(record.Stringify(), file.Stringify());
        Assert.Equal("2026-12-17c", Days(Run(Country("2026-12-17T23:50:00Z"), "2026-12-18").File));
    }

    [Fact]
    public void NothingNewRead_NoNewDay()
    {
        Assert.Null(Run(Country(), "2026-12-17").File);
        var kept = Run(Country("2026-12-17T09:30:00Z"), "2026-12-17").Record;
        Assert.Equal(kept.Stringify(), Run(Country("2026-12-17T09:30:00Z"), "2026-12-20", kept).Record.Stringify());
    }

    [Fact]
    public void ADayKeepsItsLastCompleteReading()
    {
        var first = Run(Country("2026-12-17T09:30:00Z"), "2026-12-17").Record;
        var people = With(With(Country("2026-12-17T19:30:00Z"), 1, p => p with { CountryRank = 2 }), 2, p => p with { CountryRank = 1, Pp = 5050.5 });
        var swapped = Run(people, "2026-12-17", first).Record;
        Assert.Equal("2026-12-17c", Days(swapped));
        Assert.Equal("[2,5051]", swapped["days"][0][2][0].Stringify());
        Assert.Equal("[1,5000]", swapped["days"][0][2][1].Stringify());
        var twoOnOne = With(Country("2026-12-17T21:30:00Z"), 5, p => p with { CountryRank = 4 });
        Assert.Equal(swapped.Stringify(), Run(twoOnOne, "2026-12-17", swapped).Record.Stringify());
    }

    [Fact]
    public void WhatIsntACompleteRanking()
    {
        JsNode File(Func<RankedPlayer, RankedPlayer> change) => Run(With(Country("2026-12-17T09:30:00Z"), 5, change), "2026-12-17").File;
        Assert.NotNull(File(p => p));
        Assert.Null(File(p => p with { CountryRank = 4 }));
        Assert.Null(File(p => p with { CountryRank = 40 }));
        Assert.Null(File(p => p with { Pp = 4700.01 }));
        Assert.Null(File(p => p with { Pp = 0, CountryRank = null }));
        Assert.Null(File(p => p with { Stamped = null }));
        Assert.Null(Run(Country("2026-12-18T00:30:00Z"), "2026-12-17").File);
    }

    /// <summary>The pp of players 1 to 12 on 17 December, and player 11 ahead of player 10 from the 18th.</summary>
    private static JsNode Recorded(int days = 4)
    {
        var series = JsNode.Object();
        for (var i = 0; i < 12; i++)
        {
            series.Set((i + 1).ToString(), JsNode.Parse($"[[0,1,1,{5000 - i * 100}]{(i == 10 ? ",[2,1,1,4150.25]" : i == 11 ? ",[1,1,1,3901]" : "")}]"));
        }
        var list = new[] { "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20" }.Take(days).Select(JsNode.Str).ToArray();
        return JsNode.Object().Set("days", JsNode.ArrayOf(list)).Set("series", series);
    }

    [Fact]
    public void AFinishedDayNobodyRead_GetsTheOrderOfThePpRecordedThen()
    {
        var file = Run(Country("2026-12-19T09:30:00Z"), "2026-12-19", history: Recorded()).File;
        Assert.Equal("2026-12-17e 2026-12-18e 2026-12-19c", Days(file));
        Assert.Equal("1,2,3,4,5,6,7,8,9,10", Ids(file, 0));
        Assert.Equal("1,2,3,4,5,6,7,8,9,11", Ids(file, 1));
        Assert.Equal("[11,4150]", file["days"][1][2][9].Stringify());
        Assert.Null(Run(Country(), "2026-12-17", history: Recorded()).File);
        Assert.Equal("2026-12-17e", Days(Run(Country(), "2026-12-25", history: Recorded(2)).File));
        // A day nobody's pp changed could be the export running on old data.
        Assert.Equal("2026-12-17e 2026-12-18e", Days(Run(Country(), "2026-12-20", history: Recorded(5)).File));
        Assert.Null(Run(Country().Take(9).ToArray(), "2026-12-19", history: Recorded()).File);
    }

    [Fact]
    public void AReadingIsntReplacedByAnEstimate_AndTakesItsPlace()
    {
        var read = Run(Country("2026-12-17T09:30:00Z"), "2026-12-17").Record;
        Assert.Equal("2026-12-17c 2026-12-18e", Days(Run(Country(), "2026-12-19", read, Recorded()).Record));
        var estimated = Run(Country(), "2026-12-18", history: Recorded()).Record;
        Assert.Equal("2026-12-17e", Days(estimated));
        Assert.Equal("2026-12-17c", Days(Run(Country("2026-12-17T23:50:00Z"), "2026-12-18", estimated, Recorded()).Record));
    }

    [Fact]
    public void NamesAreKeptWithTheDayEachWasFirstSeen()
    {
        var kept = Run(Country("2026-12-17T09:30:00Z"), "2026-12-17").Record;
        foreach (var (at, name) in new[] { ("2026-12-18T09:30:00Z", "Nova"), ("2026-12-18T19:30:00Z", "Novíssima"), ("2026-12-19T19:30:00Z", "Novíssima") })
        {
            kept = Run(With(Country(at), 1, p => p with { Name = name }), at[..10], kept).Record;
        }
        Assert.Equal("""[["2026-12-17","P1"],["2026-12-18","Novíssima"]]""", kept["names"]["1"].Stringify());
        Assert.Equal("""[["2026-12-17","P2"]]""", kept["names"]["2"].Stringify());
        Assert.False(kept["names"].Has("11"));
    }

    [Fact]
    public void ARestrictedPlayerIsInTheRecord_NotInTheFile()
    {
        var kept = Run(Country("2026-12-17T09:30:00Z"), "2026-12-17").Record;
        var without = Run(Country().Where(p => p.Id != 3).ToArray(), "2026-12-18", kept, hidden: new HashSet<int> { 3 });
        Assert.Equal("1,2,0,4,5,6,7,8,9,10", Ids(without.File, 0));
        Assert.False(without.File["names"].Has("3"));
        Assert.True(without.Record["names"].Has("3"));
        Assert.Equal(kept.Stringify(), Run(Country(), "2026-12-18", without.Record).File.Stringify());
    }
}
