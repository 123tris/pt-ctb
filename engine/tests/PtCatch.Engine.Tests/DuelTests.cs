using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using PtCatch.Engine.Export;
using PtCatch.Engine.Ingest;
using PtCatch.Engine.Js;
using PtCatch.Engine.Model;
using PtCatch.Engine.World;
using Xunit;

namespace PtCatch.Engine.Tests;

/// <summary>
/// Duels (Export/Build.Duels.cs, the port of tools/lib/duels.mjs): the cases and expected values of duels.test.mjs, and
/// edge values whose expected JSON is what the Node module gave for the same inputs.
/// </summary>
public sealed class DuelTests
{
    private const string Discord = "209017408016318464";
    private static readonly HashSet<double> OnSite = [1, 2, 3, 4];

    private static bool Known(double id) => OnSite.Contains(id);

    private static long Utc(int year, int month, int day, int hour, int minute = 0) =>
        new DateTimeOffset(year, month, day, hour, minute, 0, TimeSpan.Zero).ToUnixTimeSeconds();

    // ---- duels.test.mjs's fixtures --------------------------------------------------------------------------------

    private static JsNode Value(object v) => v switch
    {
        null => JsNode.NullValue,
        JsNode n => n,
        string s => JsNode.Str(s),
        bool b => JsNode.Bool(b),
        int i => JsNode.Num(i),
        long l => JsNode.Num(l),
        double d => JsNode.Num(d),
        JsNode[] a => JsNode.ArrayOf(a),
        _ => throw new ArgumentException($"no JSON for {v.GetType()}"),
    };

    private static JsNode Obj(params (string Key, object Value)[] props)
    {
        var o = JsNode.Object();
        foreach (var (key, value) in props)
        {
            o.Set(key, Value(value));
        }
        return o;
    }

    /// <summary><c>{ ...o, ...extra }</c>.</summary>
    private static JsNode With(JsNode o, params (string Key, object Value)[] extra)
    {
        var copy = JsNode.Object();
        foreach (var (key, value) in o.Props)
        {
            copy.Set(key, value);
        }
        foreach (var (key, value) in extra)
        {
            copy.Set(key, Value(value));
        }
        return copy;
    }

    private static JsNode Side(int osuId, int points, double before = 1500, double? after = null) => Obj(
        ("osuId", osuId), ("name", $"p{osuId}"), ("points", points), ("ratingBefore", before),
        ("ratingAfter", after ?? before + (points >= 3 ? 12 : -12)), ("rdAfter", 180), ("discordId", Discord));

    private static JsNode Score(int osuId, int s) =>
        Obj(("osuId", osuId), ("score", s), ("acc", 98.123), ("combo", 500), ("misses", 1), ("passed", true), ("discordId", Discord));

    private static JsNode Round(int n, int? winner, params (string Key, object Value)[] extra) => With(Obj(
        ("n", n), ("beatmapId", 1000 + n), ("stars", 6.123), ("winner", winner), ("void", null),
        ("scores", new[] { Score(1, winner == 1 ? 900000 : 800000), Score(2, winner == 2 ? 900000 : 800000) })), extra);

    private static JsNode Duel(object id, params (string Key, object Value)[] extra) => With(Obj(
        ("id", id), ("code", $"AB{id}"), ("ranked", true), ("bestOf", 5), ("status", "finished"),
        ("startedAt", $"2026-11-0{id}T20:00:00Z"), ("endedAt", $"2026-11-0{id}T20:30:00Z"), ("matchId", 118000000 + (id is int i ? i : 0)),
        ("stars", Obj(("min", 5.9), ("max", 6.9))), ("wager", 50), ("winner", 1), ("threadId", Discord), ("channelId", Discord),
        ("players", new[] { Side(1, 3), Side(2, 1) }),
        ("rounds", new[] { Round(1, 1), Round(2, 2), Round(3, null, ("void", "Wrong map")), Round(4, 1), Round(5, 1) })), extra);

    private static DuelsData Data(JsNode ratings, IEnumerable<JsNode> matches, IEnumerable<JsNode> active)
    {
        var data = new DuelsData { Ratings = ratings };
        data.Matches.AddRange(matches);
        data.Active.AddRange(active);
        return data;
    }

    /// <summary>JSON written with single quotes, for readability.</summary>
    private static string Q(string json) => json.Replace("'", "\"");

    private static string[] Keys(JsNode o) => JsNode.OrderedProps(o).Select(p => p.Key).ToArray();

    // ---- The cases of duels.test.mjs ------------------------------------------------------------------------------

    [Fact]
    public void No_Duels_folder_nothing()
    {
        var block = Build.DuelsBlock(null, Known);
        Assert.Null(block.File);
        Assert.Equal(0, block.Pages.Count);
        Assert.Empty(block.Profiles);
        Assert.Empty(block.MapIds);
        Assert.Empty(block.Events);
        Assert.Equal(JsKind.Null, block.Summary.Kind);
    }

    [Fact]
    public void A_duel_is_copied_field_by_field_osu_ids_never_Discord_ids_or_anything_the_bot_adds()
    {
        var copy = Build.DuelCopy(With(Duel(1), ("secret", "x")), Known).Node;
        Assert.Equal(["bestOf", "code", "end", "id", "mp", "players", "ranked", "rounds", "stars", "start", "status", "wager", "winner"],
            Keys(copy).OrderBy(k => k, StringComparer.Ordinal));
        Assert.Equal("""{"u":1,"name":"p1","pts":3,"before":1500,"after":1512,"rd":180}""", copy["players"][0].Stringify());
        Assert.Equal("""{"u":1,"score":900000,"acc":98.12,"combo":500,"miss":1,"pass":true}""", copy["rounds"][0]["scores"][0].Stringify());
        Assert.Equal(Utc(2026, 11, 1, 20), copy["start"].Number);
        Assert.Equal("[5.9,6.9]", copy["stars"].Stringify());
        // A void round has its reason and no winner, even if the bot named one.
        Assert.Equal(JsKind.Null, copy["rounds"][2]["winner"].Kind);
        Assert.Equal("Wrong map", copy["rounds"][2]["void"].Text);
        Assert.DoesNotContain(Discord, copy.Stringify());
    }

    [Fact]
    public void A_rounds_mod_the_bots_acronyms_in_capitals_and_null_for_anything_else()
    {
        JsNode RoundOf(params (string Key, object Value)[] extra) =>
            Build.DuelCopy(Duel(1, ("rounds", new[] { Round(1, 1, extra) })), Known).Node["rounds"][0];
        Assert.Equal(["n", "map", "stars", "mods", "winner", "void", "scores"], Keys(RoundOf(("mods", "HR"))));
        foreach (var kept in new[] { "NM", "HD", "HR", "DT", "HDHR", "HDHRDTNF" })
        {
            Assert.Equal(kept, RoundOf(("mods", kept))["mods"].Text);
        }
        // Missing (a wrong map, or a round from before the bot wrote it), and whatever isn't one to four acronyms.
        Assert.Equal(JsKind.Null, RoundOf()["mods"].Kind);
        foreach (var odd in new object[] { null, "", "hr", "H", "HDH", "HDHRDTNFEZ", "H1", " HR", "HR\n", 64, new[] { JsNode.Str("HR") }, "<b>" })
        {
            Assert.Equal(JsKind.Null, RoundOf(("mods", odd))["mods"].Kind);
        }
    }

    [Fact]
    public void Cancelled_duels_unknown_statuses_restricted_or_untracked_players_and_odd_shapes_are_left_out()
    {
        Assert.Null(Build.DuelCopy(Duel(1, ("status", "cancelled")), Known));
        Assert.Null(Build.DuelCopy(Duel(1, ("status", "weird")), Known));
        Assert.Null(Build.DuelCopy(Duel(1, ("players", new[] { Side(1, 3), Side(9, 1) })), Known)); // 9: not on the site
        Assert.Null(Build.DuelCopy(Duel(1, ("players", new[] { Side(1, 3) })), Known));
        Assert.Null(Build.DuelCopy(Duel(1, ("players", new[] { Side(1, 3), Side(1, 1) })), Known));
        Assert.Null(Build.DuelCopy(Duel(1, ("id", "7")), Known));
        // A score by someone else in the lobby isn't the duel's.
        var crowded = Build.DuelCopy(Duel(1, ("rounds", new[] { With(Round(1, 1), ("scores", new[] { Score(1, 5), Score(3, 9), Score(2, 4) })) })), Known);
        Assert.Equal([1.0, 2.0], crowded.Node["rounds"][0]["scores"].Items.Select(s => s["u"].Number));
    }

    [Fact]
    public void Unranked_and_abandoned_duels_carry_no_rating_change_an_abandoned_one_has_no_winner_ranked_or_not()
    {
        var unranked = Build.DuelCopy(Duel(1, ("ranked", false)), Known).Node;
        Assert.True(unranked["players"][0]["after"].IsUndefined);
        var abandoned = Build.DuelCopy(Duel(1, ("status", "abandoned"), ("winner", 1)), Known).Node;
        Assert.True(abandoned["ranked"].BoolValue);
        Assert.Equal(JsKind.Null, abandoned["winner"].Kind);
        Assert.True(abandoned["players"][0]["before"].IsUndefined);
    }

    [Fact]
    public void A_live_duel_keeps_only_its_allow_listed_fields()
    {
        var live = Build.LiveCopy(Obj(
            ("id", 9), ("code", "ZZ"), ("ranked", true), ("bestOf", 5), ("startedAt", "2026-11-03T21:00:00Z"), ("matchId", 1), ("threadId", Discord),
            ("challengerDiscordId", Discord), ("lastEventId", 55),
            ("players", new[] { Obj(("osuId", 3), ("name", "p3"), ("points", 2), ("discordId", Discord)), Obj(("osuId", 4), ("name", "p4"), ("points", 1)) })), Known);
        Assert.Equal(
            $$"""{"id":9,"code":"ZZ","ranked":true,"bestOf":5,"start":{{Utc(2026, 11, 3, 21)}},"mp":1,"players":[{"u":3,"name":"p3","pts":2},{"u":4,"name":"p4","pts":1}]}""",
            live.Stringify());
        Assert.Null(Build.LiveCopy(Obj(("id", 9), ("players", new[] { Obj(("osuId", 3)), Obj(("osuId", 8)) })), Known));
    }

    [Fact]
    public void The_block_ladder_live_recent_pages_profiles_events_and_the_summary()
    {
        var ratings = Obj(
            ("1", Obj(("name", "p1"), ("r", 1620.4), ("rd", 80), ("vol", 0.06), ("lastAt", "2026-11-05T20:30:00Z"), ("w", 6), ("l", 1), ("streak", 3), ("peak", 1650), ("discordId", Discord))),
            ("2", Obj(("name", "p2"), ("r", 1480), ("rd", 95), ("w", 2), ("l", 5), ("streak", -2), ("peak", 1500))),
            ("3", Obj(("name", "p3"), ("r", 1700), ("rd", 200), ("w", 2), ("l", 0), ("streak", 2), ("peak", 1700))), // provisional: after the rated ones
            ("4", Obj(("name", "p4"), ("r", 1500), ("rd", 350), ("w", 0), ("l", 0))), // no ranked duel
            ("9", Obj(("name", "restricted"), ("r", 2000), ("rd", 50), ("w", 9), ("l", 0))));
        var matches = new[]
        {
            Duel(1), Duel(2, ("winner", 2), ("players", new[] { Side(1, 1), Side(2, 3) }), ("status", "forfeit")), Duel(3, ("status", "cancelled")),
            Duel(4, ("status", "abandoned"), ("players", new[] { Side(1, 1), Side(2, 1) })), Duel(5, ("ranked", false), ("players", new[] { Side(1, 3), Side(3, 0) })),
        };
        var active = Obj(("id", 6), ("players", new[] { Obj(("osuId", 3), ("points", 1)), Obj(("osuId", 4), ("points", 0)) }), ("startedAt", "2026-11-06T20:00:00Z"));
        var block = Build.DuelsBlock(Data(ratings, matches, [active]), Known);
        var file = block.File;

        Assert.Equal("[[1,1,false],[2,2,false],[3,null,true]]",
            Build.ArrayOf(file["ladder"].Items.Select(r => JsNode.ArrayOf(r["u"], r["rank"], r["prov"]))).Stringify());
        Assert.Equal(
            $$"""{"u":1,"name":"p1","r":1620,"rd":80,"w":6,"l":1,"streak":3,"peak":1650,"last":{{Utc(2026, 11, 5, 20, 30)}},"prov":false,"rank":1}""",
            file["ladder"][0].Stringify());
        Assert.True(Rules.DuelProvisionalRd > 95 && Rules.DuelProvisionalRd <= 200);
        Assert.Equal([6.0], file["live"].Items.Select(d => d["id"].Number));
        Assert.Equal([5.0, 4, 2, 1], file["recent"].Items.Select(d => d["id"].Number)); // newest first, the cancelled one gone
        Assert.Equal(4, file["total"].Number);
        Assert.Equal(["1001", "1002", "1003", "1004", "1005"], Keys(file["maps"]));
        Assert.Equal(["duels/0.json"], Keys(block.Pages));
        Assert.Equal(["1", "2", "4", "5"], Keys(block.Pages["duels/0.json"]["duels"]));
        Assert.Equal("duels/12.json", Rules.DuelFile(1234));

        var p1 = block.Profiles[1];
        Assert.Equal("""{"r":1620,"rd":80,"prov":false,"rank":1,"w":6,"l":1,"streak":3,"peak":1650}""", p1["rating"].Stringify());
        Assert.Equal("""[[5,"w",3,[3,0]],[4,"x",2,[1,1]],[2,"l",2,[1,3]],[1,"w",2,[3,1]]]""",
            Build.ArrayOf(p1["recent"].Items.Select(d => JsNode.ArrayOf(d["id"], d["res"], d["opp"], d["s"]))).Stringify());
        Assert.Equal(1, p1["recent"][2]["ff"].Number);
        Assert.Equal(12, p1["recent"][3]["d"].Number);
        Assert.True(p1["recent"][0]["d"].IsUndefined); // unranked
        // Head to head: the abandoned duel counts for nobody; most-played opponent first.
        Assert.Equal("[[2,1,1],[3,1,0]]", p1["h2h"].Stringify());
        Assert.True(block.Profiles[3]["rating"]["prov"].BoolValue);
        Assert.False(block.Profiles.ContainsKey(9));

        // Ranked results only, newest first; a forfeit says so.
        Assert.Equal(
            $$"""[{"t":{{Utc(2026, 11, 2, 20, 30)}},"k":"duel","u":2,"v":1,"d":2,"sc":[3,1],"r":12,"ff":1},{"t":{{Utc(2026, 11, 1, 20, 30)}},"k":"duel","u":1,"v":2,"d":1,"sc":[3,1],"r":12}]""",
            Build.ArrayOf(block.Events).Stringify());
        Assert.Equal("""{"live":1,"players":3,"total":4,"leader":1}""", block.Summary.Stringify());
        var everything = file.Stringify() + block.Pages.Stringify() + string.Concat(block.Profiles.Values.Select(p => p.Stringify())) + Build.ArrayOf(block.Events).Stringify();
        Assert.DoesNotContain(Discord, everything);
        Assert.DoesNotContain("restricted", file.Stringify());
    }

    [Fact]
    public void The_same_duel_in_two_month_files_counts_once_as_the_later_file_has_it()
    {
        var block = Build.DuelsBlock(Data(JsNode.Object(), [Duel(1, ("code", "OLD")), Duel(1, ("code", "NEW"))], []), Known);
        Assert.Equal(["NEW"], block.File["recent"].Items.Select(d => d["code"].Text));
    }

    [Fact]
    public void The_Duels_folder_ratings_every_month_of_matches_and_only_state_json_s_active_list()
    {
        var root = Directory.CreateTempSubdirectory("duels-").FullName;
        try
        {
            Assert.Null(BotDataReader.LoadDuels(root, null));
            Directory.CreateDirectory(Path.Combine(root, "Duels", "matches"));
            var empty = BotDataReader.LoadDuels(root, null);
            Assert.Equal("{}", empty.Ratings.Stringify());
            Assert.Empty(empty.Matches);
            Assert.Empty(empty.Active);
            void Write(string file, string text) => File.WriteAllText(Path.Combine(root, "Duels", file), text);
            Write("ratings.json", """{"players":{"1":{"r":1500}}}""");
            Write("matches/2026-12.json", Obj(("duels", new[] { Duel(2) })).Stringify());
            Write("matches/2026-11.json", Obj(("duels", new[] { Duel(1) })).Stringify());
            Write("matches/notes.json", Obj(("duels", new[] { Duel(3) })).Stringify());
            Write("matches/2027-01.json", "{ not json");
            Write("state.json", Obj(("channelId", Discord), ("challenges", new[] { Obj(("discordId", Discord)) }), ("active", new[] { Obj(("id", 5)) }), ("nextId", 6)).Stringify());
            var loaded = BotDataReader.LoadDuels(root, null);
            Assert.Equal("""{"1":{"r":1500}}""", loaded.Ratings.Stringify());
            Assert.Equal([1.0, 2.0], loaded.Matches.Select(d => d["id"].Number));
            Assert.Equal("""[{"id":5}]""", Build.ArrayOf(loaded.Active).Stringify());
            Assert.Equal([1001.0, 1002, 1003, 1004, 1005, 1001, 1002, 1003, 1004, 1005], Build.DuelMapIds(loaded));
        }
        finally
        {
            Directory.Delete(root, true);
        }
    }

    [Fact]
    public void Before_the_bot_has_written_any_duels_an_empty_folder_empty_files_or_junk_all_export_with_nothing_to_show()
    {
        var root = Directory.CreateTempSubdirectory("duels-empty-").FullName;
        var states = new List<DuelsData>();
        try
        {
            void Write(string file, string text) => File.WriteAllText(Path.Combine(root, "Duels", file), text);
            Directory.CreateDirectory(Path.Combine(root, "Duels", "matches"));
            states.Add(BotDataReader.LoadDuels(root, null)); // empty folder, empty matches/
            Write("ratings.json", "");
            Write("state.json", "");
            states.Add(BotDataReader.LoadDuels(root, null)); // empty files
            Write("ratings.json", "{}");
            Write("state.json", """{"active":null}""");
            Write("matches/2026-11.json", """{"duels":null}""");
            states.Add(BotDataReader.LoadDuels(root, null));
            Write("ratings.json", """{"players":[]}""");
            Write("matches/2026-11.json", "[]");
            Write("matches/2026-12.json", """{"duels":[null, 5, {"id":1}]}""");
            states.Add(BotDataReader.LoadDuels(root, null));
            // Anything after the value is as unparsable as it is to JSON.parse.
            Write("matches/2026-12.json", """{"duels":[{"id":1}]} {"duels":[]}""");
            states.Add(BotDataReader.LoadDuels(root, null));
        }
        finally
        {
            Directory.Delete(root, true);
        }
        foreach (var loaded in states)
        {
            Assert.Equal("{}", loaded.Ratings.Stringify());
            Assert.Empty(loaded.Active);
            var block = Build.DuelsBlock(loaded, Known);
            Assert.Equal("""{"ladder":[],"live":[],"recent":[],"total":0,"maps":{}}""", block.File.Stringify());
            Assert.Equal(0, block.Pages.Count);
            Assert.Equal("""{"live":0,"players":0,"total":0,"leader":null}""", block.Summary.Stringify());
        }
        Assert.Empty(states[^1].Matches);
    }

    // ---- Team duels and tournament matches (the bot's Docs/tournaments-contract.md §1 and §2) ---------------------

    private static JsNode Member(int osuId, object team, int points) => Obj(
        ("osuId", osuId), ("name", $"p{osuId}"), ("team", team), ("points", points), ("ratingBefore", null), ("ratingAfter", null),
        ("rdAfter", null), ("discordId", Discord));

    // The scores are out of the players' order, and a spectator's is among them.
    private static JsNode TeamRound(int n, int? winnerTeam, params (string Key, object Value)[] extra) => With(Obj(
        ("n", n), ("beatmapId", 2000 + n), ("stars", 5.1), ("mods", "NM"), ("winner", null), ("winnerTeam", winnerTeam), ("void", null),
        ("scores", new[] { Score(3, 700000), Score(1, 800000), Score(9, 999999), Score(4, 600000), Score(2, 500000) })), extra);

    private static JsNode TeamDuel(int id, params (string Key, object Value)[] extra) => With(Obj(
        ("id", id), ("code", $"TM{id}"), ("size", 2), ("ranked", false), ("bestOf", 5), ("status", "finished"),
        ("startedAt", $"2026-12-0{id}T21:00:00Z"), ("endedAt", $"2026-12-0{id}T21:34:00Z"), ("matchId", 118000100 + id),
        ("stars", Obj(("min", 4.8), ("max", 5.8))), ("wager", 50), ("winner", null), ("winnerTeam", 0), ("threadId", Discord),
        ("teams", new[] { Obj(("name", null), ("points", 3)), Obj(("name", null), ("points", 1)) }),
        ("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 1, 1), Member(4, 1, 1) }),
        ("rounds", new[] { TeamRound(1, 0), TeamRound(2, 1), TeamRound(3, null, ("void", "Wrong mods")), TeamRound(4, 0), TeamRound(5, 0) })), extra);

    private static JsNode TournamentDuel(int id, params (string Key, object Value)[] extra) => With(TeamDuel(id,
        ("wager", 0), ("bestOf", 11), ("winnerTeam", 1),
        ("tournament", Obj(("id", 3), ("match", 8), ("round", "w2"), ("name", " Taça de Inverno 2v2 "), ("organiser", Discord))),
        ("teams", new[] { Obj(("name", "Prato Cheio"), ("points", 2)), Obj(("name", "Fruta da Época"), ("points", 4)) }),
        ("roll", Obj(("winnerTeam", 1), ("rolls", Nums(41, 87)))),
        ("bans", new[] { Obj(("team", 0), ("slot", "DT2"), ("beatmapId", 2397952)), Obj(("team", 1), ("slot", "NM4"), ("beatmapId", 3920486)) }),
        ("rounds", new[]
        {
            TeamRound(1, 1, ("slot", "HR1"), ("pickedBy", 1), ("mods", "HR")), TeamRound(2, 0, ("slot", "FM1"), ("pickedBy", 0), ("mods", "FM")),
            TeamRound(3, 1, ("slot", "TB"), ("pickedBy", null)),
        })), extra);

    // A tournament's 1v1 match: no `size`, a `winner`, and the team fields as well.
    private static JsNode Tournament1v1(int id, params (string Key, object Value)[] extra) => With(Duel(id,
        ("ranked", false), ("wager", 0), ("winnerTeam", 0), ("tournament", Obj(("id", 3), ("match", 2), ("round", "gf"), ("name", "Taça de Inverno"))),
        ("teams", new[] { Obj(("name", "p1"), ("points", 3)), Obj(("name", "p2"), ("points", 1)) }),
        ("players", new[] { Member(1, 0, 3), Member(2, 1, 1) }),
        ("rounds", new[]
        {
            Round(1, 1, ("winnerTeam", 0), ("slot", "NM1"), ("pickedBy", 0), ("mods", "NM")), Round(2, 2, ("winnerTeam", 1), ("slot", "HD1"), ("pickedBy", 1), ("mods", "HD")),
        })), extra);

    private static JsNode[] Nums(params double[] values) => values.Select(JsNode.Num).ToArray();

    private static readonly string[] DuelKeys = ["id", "code", "ranked", "bestOf", "status", "start", "end", "mp", "stars", "wager", "winner", "players", "rounds"];
    private static readonly string[] RoundKeys = ["n", "map", "stars", "mods", "winner", "void", "scores"];

    /// <summary><c>list.map(x => [a(x), b(x), …])</c>, as JSON.</summary>
    private static string Rows(IEnumerable<JsNode> list, params Func<JsNode, JsNode>[] columns) =>
        Build.ArrayOf(list.Select(x => JsNode.ArrayOf(columns.Select(c => c(x)).ToArray()))).Stringify();

    [Fact]
    public void A_plain_1v1_is_written_byte_for_byte_as_it_was_before_there_were_teams()
    {
        var rounds = new[] { Round(1, 1, ("mods", "HR")), Round(3, null, ("void", "Wrong map")) };
        var plain = Duel(1, ("rounds", rounds));
        var before = Q(
            "{'id':1,'code':'AB1','ranked':true,'bestOf':5,'status':'finished','start':1793563200,'end':1793565000,'mp':118000001," +
            "'stars':[5.9,6.9],'wager':50,'winner':1,'players':[{'u':1,'name':'p1','pts':3,'before':1500,'after':1512,'rd':180}," +
            "{'u':2,'name':'p2','pts':1,'before':1500,'after':1488,'rd':180}],'rounds':[{'n':1,'map':1001,'stars':6.12,'mods':'HR','winner':1," +
            "'void':null,'scores':[{'u':1,'score':900000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':2,'score':800000,'acc':98.12," +
            "'combo':500,'miss':1,'pass':true}]},{'n':3,'map':1003,'stars':6.12,'mods':null,'winner':null,'void':'Wrong map','scores':[{'u':1," +
            "'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':2,'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true}]}]}");
        Assert.Equal(before, Build.DuelCopy(plain, Known).Node.Stringify());
        // Without a `size` of 2 or 3 or a `tournament`, team fields the bot might add change nothing; nor does a size of 1.
        var dressed = With(plain, ("size", 1), ("tournament", null), ("winnerTeam", 0),
            ("teams", new[] { Obj(("name", "A"), ("points", 3)), Obj(("name", "B"), ("points", 1)) }), ("roll", null), ("bans", null),
            ("players", new[] { With(Side(1, 3), ("team", 0)), With(Side(2, 1), ("team", 1)) }),
            ("rounds", rounds.Select(r => With(r, ("winnerTeam", 0), ("slot", "NM1"), ("pickedBy", 0))).ToArray()));
        Assert.Equal(before, Build.DuelCopy(dressed, Known).Node.Stringify());
        var players = new[] { Obj(("osuId", 3), ("name", "p3"), ("points", 2)), Obj(("osuId", 4), ("name", "p4"), ("points", 1)) };
        var live = Obj(("id", 9), ("code", "ZZ"), ("ranked", true), ("bestOf", 5), ("startedAt", "2026-11-03T21:00:00Z"), ("matchId", 1), ("players", players));
        const string liveBefore = """{"id":9,"code":"ZZ","ranked":true,"bestOf":5,"start":1793739600,"mp":1,"players":[{"u":3,"name":"p3","pts":2},{"u":4,"name":"p4","pts":1}]}""";
        Assert.Equal(liveBefore, Build.LiveCopy(live, Known).Stringify());
        Assert.Equal(liveBefore, Build.LiveCopy(With(live, ("size", 1), ("tournament", null), ("teams", Array.Empty<JsNode>()),
            ("players", players.Select((p, team) => With(p, ("team", team))).ToArray())), Known).Stringify());
        // Best of 11 is a format now; anything else still isn't.
        Assert.Equal("[11,null,null]", Build.ArrayOf(new[] { 11, 13, 2 }.Select(bestOf => Build.DuelCopy(Duel(1, ("bestOf", bestOf)), Known).Node["bestOf"])).Stringify());
    }

    [Fact]
    public void A_2v2_duel_its_teams_every_player_the_winning_team_and_each_rounds_scores_in_the_players_order()
    {
        var copy = Build.DuelCopy(With(TeamDuel(1), ("secret", "x")), Known).Node;
        Assert.Equal([.. DuelKeys, "size", "teams", "won"], Keys(copy));
        Assert.Equal("[2,false,null,0,50,5]", JsNode.ArrayOf(copy["size"], copy["ranked"], copy["winner"], copy["won"], copy["wager"], copy["bestOf"]).Stringify());
        Assert.Equal("""[{"name":null,"pts":3},{"name":null,"pts":1}]""", copy["teams"].Stringify());
        Assert.Equal(
            """[{"u":1,"name":"p1","pts":3,"team":0},{"u":2,"name":"p2","pts":3,"team":0},{"u":3,"name":"p3","pts":1,"team":1},{"u":4,"name":"p4","pts":1,"team":1}]""",
            copy["players"].Stringify());
        Assert.Equal([.. RoundKeys, "won"], Keys(copy["rounds"][0]));
        // No round has a winning player; a void round has no winning team either, even if the bot named one.
        Assert.Equal("""[[null,0,null],[null,1,null],[null,null,"Wrong mods"],[null,0,null],[null,0,null]]""",
            Rows(copy["rounds"].Items, r => r["winner"], r => r["won"], r => r["void"]));
        Assert.Equal(JsKind.Null, Build.DuelCopy(TeamDuel(1, ("rounds", new[] { TeamRound(1, 1, ("void", "Wrong mods")) })), Known).Node["rounds"][0]["won"].Kind);
        Assert.Equal("[[1,800000],[2,500000],[3,700000],[4,600000]]", Rows(copy["rounds"][0]["scores"].Items, s => s["u"], s => s["score"]));
        Assert.Equal("""{"u":1,"score":800000,"acc":98.12,"combo":500,"miss":1,"pass":true}""", copy["rounds"][0]["scores"][0].Stringify());
        // A player with no score in a round isn't listed there; one with two keeps the first.
        var sparse = Build.DuelCopy(TeamDuel(1, ("rounds", new[] { TeamRound(1, 0, ("scores", new[] { Score(4, 1), Score(2, 2), Score(4, 3) })) })), Known).Node;
        Assert.Equal("[[2,2],[4,1]]", Rows(sparse["rounds"][0]["scores"].Items, s => s["u"], s => s["score"]));
        Assert.DoesNotContain(Discord, copy.Stringify());
        // The whole duel, as duels.mjs writes it.
        Assert.Equal(
            Q("{'id':1,'code':'TM1','ranked':false,'bestOf':5,'status':'finished','start':1796158800,'end':1796160840,'mp':118000101,'stars':[4.8,5.8]," +
              "'wager':50,'winner':null,'players':[{'u':1,'name':'p1','pts':3,'team':0},{'u':2,'name':'p2','pts':3,'team':0},{'u':3,'name':'p3','pts':1,'team':1}," +
              "{'u':4,'name':'p4','pts':1,'team':1}],'rounds':[{'n':1,'map':2001,'stars':5.1,'mods':'NM','winner':null,'void':null,'scores':[" +
              "{'u':1,'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':2,'score':500000,'acc':98.12,'combo':500,'miss':1,'pass':true}," +
              "{'u':3,'score':700000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':4,'score':600000,'acc':98.12,'combo':500,'miss':1,'pass':true}],'won':0}," +
              "{'n':3,'map':2003,'stars':5.1,'mods':'NM','winner':null,'void':'Wrong mods','scores':[" +
              "{'u':1,'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':2,'score':500000,'acc':98.12,'combo':500,'miss':1,'pass':true}," +
              "{'u':3,'score':700000,'acc':98.12,'combo':500,'miss':1,'pass':true},{'u':4,'score':600000,'acc':98.12,'combo':500,'miss':1,'pass':true}],'won':null}]," +
              "'size':2,'teams':[{'name':null,'pts':3},{'name':null,'pts':1}],'won':0}"),
            Build.DuelCopy(TeamDuel(1, ("rounds", new[] { TeamRound(1, 0), TeamRound(3, null, ("void", "Wrong mods")) })), Known).Node.Stringify());

        // Team 0's players come first, each team in the bot's order, whatever order the bot listed them in.
        var mixed = Build.DuelCopy(TeamDuel(1, ("players", new[] { Member(4, 1, 1), Member(2, 0, 3), Member(3, 1, 1), Member(1, 0, 3) })), Known).Node;
        Assert.Equal("[[2,0],[1,0],[4,1],[3,1]]", Rows(mixed["players"].Items, p => p["u"], p => p["team"]));
        // Never ranked and never with a rating change, whatever the record says; the winning team is 0, 1 or null.
        var odd = Build.DuelCopy(TeamDuel(1, ("ranked", true), ("winner", 1), ("winnerTeam", 2), ("players", new[]
        {
            With(Member(1, 0, 3), ("ratingBefore", 1500), ("ratingAfter", 1512)), Member(2, 0, 3), Member(3, 1, 1), Member(4, 1, 1),
        })), Known).Node;
        Assert.Equal("[false,null,null]", JsNode.ArrayOf(odd["ranked"], odd["winner"], odd["won"]).Stringify());
        Assert.Equal(["u", "name", "pts", "team"], Keys(odd["players"][0]));
        // Abandoned: nobody won. A forfeit can have no rounds.
        Assert.Equal(JsKind.Null, Build.DuelCopy(TeamDuel(1, ("status", "abandoned")), Known).Node["won"].Kind);
        Assert.Equal(1, Build.DuelCopy(TeamDuel(1, ("status", "forfeit"), ("rounds", Array.Empty<JsNode>()), ("winnerTeam", 1)), Known).Node["won"].Number);
        // 3v3.
        var big = Build.DuelCopy(TeamDuel(1, ("size", 3), ("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(5, 0, 3), Member(3, 1, 1), Member(4, 1, 1), Member(6, 1, 1) })),
            id => id is >= 1 and <= 6).Node;
        Assert.Equal(3, big["size"].Number);
        Assert.Equal([1.0, 2, 5, 3, 4, 6], big["players"].Items.Select(p => p["u"].Number));
    }

    [Fact]
    public void A_tournament_2v2_the_tournaments_tag_the_teams_names_the_roll_the_bans_and_each_rounds_slot_and_who_picked_it()
    {
        var copy = Build.DuelCopy(TournamentDuel(2), Known).Node;
        Assert.Equal([.. DuelKeys, "size", "teams", "won", "tn", "roll", "bans"], Keys(copy));
        Assert.Equal("""{"id":3,"match":8,"round":"w2","name":"Taça de Inverno 2v2"}""", copy["tn"].Stringify());
        Assert.Equal("""[{"name":"Prato Cheio","pts":2},{"name":"Fruta da Época","pts":4}]""", copy["teams"].Stringify());
        Assert.Equal("[2,1,null,null,11,false]", JsNode.ArrayOf(copy["size"], copy["won"], copy["winner"], copy["wager"], copy["bestOf"], copy["ranked"]).Stringify());
        Assert.Equal("""{"won":1,"rolls":[41,87]}""", copy["roll"].Stringify());
        Assert.Equal("""[{"team":0,"slot":"DT2","map":2397952},{"team":1,"slot":"NM4","map":3920486}]""", copy["bans"].Stringify());
        Assert.Equal([.. RoundKeys, "won", "slot", "pick"], Keys(copy["rounds"][0]));
        Assert.Equal("""[["HR1",1,"HR",1,null],["FM1",0,"FM",0,null],["TB",null,"NM",1,null]]""",
            Rows(copy["rounds"].Items, r => r["slot"], r => r["pick"], r => r["mods"], r => r["won"], r => r["winner"]));
        Assert.DoesNotContain(Discord, copy.Stringify());
        // The end of the duel, as duels.mjs writes it.
        Assert.EndsWith(
            Q("'won':1,'slot':'TB','pick':null}],'size':2,'teams':[{'name':'Prato Cheio','pts':2},{'name':'Fruta da Época','pts':4}],'won':1," +
              "'tn':{'id':3,'match':8,'round':'w2','name':'Taça de Inverno 2v2'},'roll':{'won':1,'rolls':[41,87]}," +
              "'bans':[{'team':0,'slot':'DT2','map':2397952},{'team':1,'slot':'NM4','map':3920486}]}"),
            copy.Stringify());

        // A match on rolled maps has no roll, bans, slots or picks.
        var rolled = Build.DuelCopy(TournamentDuel(2, ("roll", null), ("bans", JsNode.Undefined), ("rounds", new[] { TeamRound(1, 1) })), Known).Node;
        Assert.Equal("[null,[],null,null]", JsNode.ArrayOf(rolled["roll"], rolled["bans"], rolled["rounds"][0]["slot"], rolled["rounds"][0]["pick"]).Stringify());
        // What doesn't fit: a roll that isn't two whole numbers from 0 to 100, a ban without a team, a pool slot and a map, a
        // slot or a round key that isn't one, a long name.
        foreach (var rolls in new object[] { Nums(41), Nums(41, 87, 3), Nums(41, 101), Nums(-1, 87), Nums(41.5, 87), new[] { JsNode.Str("41"), JsNode.Num(87) }, null, "41-87" })
        {
            Assert.Equal(JsKind.Null, Build.DuelCopy(TournamentDuel(2, ("roll", Obj(("winnerTeam", 1), ("rolls", rolls)))), Known).Node["roll"].Kind);
        }
        Assert.Equal("""{"won":null,"rolls":[0,100]}""",
            Build.DuelCopy(TournamentDuel(2, ("roll", Obj(("winnerTeam", 2), ("rolls", Nums(0, 100))))), Known).Node["roll"].Stringify());
        var bans = new[]
        {
            Obj(("team", 2), ("slot", "NM1"), ("beatmapId", 5)), Obj(("team", 0), ("slot", "NM0"), ("beatmapId", 5)), Obj(("team", 0), ("slot", "nm1"), ("beatmapId", 5)),
            Obj(("team", 0), ("slot", "TB1"), ("beatmapId", 5)), Obj(("team", 0), ("slot", "NM1"), ("beatmapId", "5")), JsNode.NullValue, JsNode.Num(7),
            Obj(("team", 1), ("slot", "TB"), ("beatmapId", 6), ("by", Discord)), Obj(("team", 0), ("slot", "FM9"), ("beatmapId", 5)),
        };
        Assert.Equal("""[{"team":1,"slot":"TB","map":6},{"team":0,"slot":"FM9","map":5}]""", Build.DuelCopy(TournamentDuel(2, ("bans", bans)), Known).Node["bans"].Stringify());
        var slots = new object[] { "NM1", "HD2", "HR3", "DT4", "FM5", "TB", "EZ1", "NM10", "NM", "TB\n", " NM1", 3, null };
        Assert.Equal(
            """[["NM1",0],["HD2",1],["HR3",null],["DT4",null],["FM5",null],["TB",null],[null,null],[null,null],[null,null],[null,null],[null,null],[null,null],[null,null]]""",
            Rows(Build.DuelCopy(TournamentDuel(2, ("rounds", slots.Select((slot, i) => TeamRound(i + 1, 0, ("slot", slot), ("pickedBy", i))).ToArray())), Known).Node["rounds"].Items,
                r => r["slot"], r => r["pick"]));
        JsNode Tagged(object tournament) => Build.DuelCopy(TournamentDuel(2, ("tournament", tournament)), Known)?.Node["tn"];
        Assert.Equal("""["w1","l2","gf","12345678",null,null,null,null,null,null,null]""",
            Build.ArrayOf(new object[] { "w1", "l2", "gf", "12345678", "123456789", "W1", "w-1", "", "w1\n", 4, null }
                .Select(round => Tagged(Obj(("id", 3), ("match", 8), ("round", round), ("name", "x")))["round"])).Stringify());
        Assert.Equal($$"""{"id":3,"match":8,"round":null,"name":"{{new string('n', 60)}}"}""",
            Tagged(Obj(("id", 3), ("match", 8), ("name", $"  {new string('n', 70)}  "))).Stringify());
        Assert.Equal("""{"id":3,"match":8,"round":null,"name":null}""", Tagged(Obj(("id", 3), ("match", 8), ("name", 7))).Stringify());
        // A tournament tag without the site's two numbers isn't one: the duel is left out.
        foreach (var tournament in new object[]
        {
            Obj(), Obj(("id", 3)), Obj(("id", 0), ("match", 8)), Obj(("id", "3"), ("match", 8)), Obj(("id", 3), ("match", 8.5)), "x", 3, true, Array.Empty<JsNode>(),
        })
        {
            Assert.Null(Tagged(tournament));
        }
    }

    [Fact]
    public void A_tournament_1v1_one_a_side_with_the_winner_as_well_as_the_winning_team()
    {
        var copy = Build.DuelCopy(Tournament1v1(3), Known).Node;
        Assert.Equal([.. DuelKeys, "size", "teams", "won", "tn", "roll", "bans"], Keys(copy));
        Assert.Equal("[1,1,0,false,null]", JsNode.ArrayOf(copy["size"], copy["winner"], copy["won"], copy["ranked"], copy["wager"]).Stringify());
        Assert.Equal("""{"id":3,"match":2,"round":"gf","name":"Taça de Inverno"}""", copy["tn"].Stringify());
        Assert.Equal("""[{"u":1,"name":"p1","pts":3,"team":0},{"u":2,"name":"p2","pts":1,"team":1}]""", copy["players"].Stringify());
        Assert.Equal("""[{"name":"p1","pts":3},{"name":"p2","pts":1}]""", copy["teams"].Stringify());
        Assert.Equal("[null,[]]", JsNode.ArrayOf(copy["roll"], copy["bans"]).Stringify());
        Assert.Equal([.. RoundKeys, "won", "slot", "pick"], Keys(copy["rounds"][0]));
        Assert.Equal("""[[1,0,"NM1",0,[1,2]],[2,1,"HD1",1,[1,2]]]""",
            Rows(copy["rounds"].Items, r => r["winner"], r => r["won"], r => r["slot"], r => r["pick"], r => Build.ArrayOf(r["scores"].Items.Select(s => s["u"]))));
        // The whole duel, as duels.mjs writes it.
        Assert.Equal(
            Q("{'id':3,'code':'AB3','ranked':false,'bestOf':5,'status':'finished','start':1793736000,'end':1793737800,'mp':118000003,'stars':[5.9,6.9]," +
              "'wager':null,'winner':1,'players':[{'u':1,'name':'p1','pts':3,'team':0},{'u':2,'name':'p2','pts':1,'team':1}],'rounds':[" +
              "{'n':1,'map':1001,'stars':6.12,'mods':'NM','winner':1,'void':null,'scores':[{'u':1,'score':900000,'acc':98.12,'combo':500,'miss':1,'pass':true}," +
              "{'u':2,'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true}],'won':0,'slot':'NM1','pick':0}," +
              "{'n':2,'map':1002,'stars':6.12,'mods':'HD','winner':2,'void':null,'scores':[{'u':1,'score':800000,'acc':98.12,'combo':500,'miss':1,'pass':true}," +
              "{'u':2,'score':900000,'acc':98.12,'combo':500,'miss':1,'pass':true}],'won':1,'slot':'HD1','pick':1}],'size':1," +
              "'teams':[{'name':'p1','pts':3},{'name':'p2','pts':1}],'won':0,'tn':{'id':3,'match':2,'round':'gf','name':'Taça de Inverno'},'roll':null,'bans':[]}"),
            copy.Stringify());
        // Its two players are a team each; a ranked one (the bot plays none) keeps no rating change.
        Assert.Null(Build.DuelCopy(Tournament1v1(3, ("players", new[] { Member(1, 0, 3), Member(2, 0, 1) })), Known));
        Assert.Null(Build.DuelCopy(Tournament1v1(3, ("players", new[] { Side(1, 3), Side(2, 1) })), Known));
        var ranked = Build.DuelCopy(Tournament1v1(3, ("ranked", true), ("players", new[] { With(Side(1, 3), ("team", 0)), With(Side(2, 1), ("team", 1)) })), Known).Node;
        Assert.True(ranked["ranked"].BoolValue);
        Assert.Equal(["u", "name", "pts", "team"], Keys(ranked["players"][0]));
    }

    [Fact]
    public void A_team_duel_with_a_player_the_site_doesn_t_show_or_with_team_fields_that_don_t_add_up_is_left_out_whole()
    {
        Duel Left(params (string Key, object Value)[] extra) => Build.DuelCopy(TeamDuel(1, extra), Known);
        Assert.NotNull(Left());
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 1, 1), Member(9, 1, 1) }))); // 9: not on the site
        Assert.Null(Build.LiveCopy(TeamDuel(1, ("players", new[] { Member(1, 0, 3), Member(9, 0, 3), Member(3, 1, 1), Member(4, 1, 1) })), Known));
        // Team numbers that aren't 0 or 1, or a team with too many players.
        foreach (var team in new object[] { 2, -1, "0", null, JsNode.Undefined, 0.5, true })
        {
            Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 1, 1), Member(4, team, 1) })));
        }
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 0, 3), Member(4, 1, 1) })));
        Assert.Null(Left(("players", new[] { Member(1, 1, 3), Member(2, 1, 3), Member(3, 1, 3), Member(4, 1, 1) })));
        // A player twice.
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 1, 1), Member(1, 1, 1) })));
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(1, 0, 3), Member(3, 1, 1), Member(4, 1, 1) })));
        // The wrong number of players for the size.
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(3, 1, 1) })));
        Assert.Null(Left(("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 1, 1) })));
        Assert.Null(Left(("size", 3)));
        Assert.Null(Left(("players", "p1, p2")));
        // A size that isn't 1, 2 or 3, also on what would otherwise be a 1v1.
        foreach (var size in new object[] { 0, 4, "2", 2.5, true, Array.Empty<JsNode>() })
        {
            Assert.Null(Left(("size", size)));
        }
        Assert.Null(Build.DuelCopy(Duel(1, ("size", 4)), Known));
        Assert.Null(Build.DuelCopy(Duel(1, ("size", 2)), Known));
        // Not two teams.
        foreach (var teams in new object[]
        {
            JsNode.Undefined, null, Array.Empty<JsNode>(), new[] { Obj(("name", null), ("points", 3)) }, new[] { Obj(), Obj(), Obj() }, Obj(("0", Obj()), ("1", Obj())),
        })
        {
            Assert.Null(Left(("teams", teams)));
        }
        Assert.Equal($$"""[{"name":null,"pts":0},{"name":"{{new string('t', 40)}}","pts":0}]""",
            Left(("teams", new[] { JsNode.NullValue, Obj(("name", $" {new string('t', 50)} "), ("points", -1)) })).Node["teams"].Stringify());
    }

    [Fact]
    public void A_live_team_duel_or_tournament_match_has_its_size_teams_each_players_team_and_the_tournaments_tag()
    {
        var live = With(TeamDuel(7), ("lastEventId", 55), ("challengerDiscordId", Discord), ("endedAt", JsNode.Undefined),
            ("teams", new[] { Obj(("name", null), ("points", 1)), Obj(("name", null), ("points", 0)) }));
        Assert.Equal(
            Q($"{{'id':7,'code':'TM7','ranked':false,'bestOf':5,'start':{Utc(2026, 12, 7, 21)},'mp':118000107,'players':[{{'u':1,'name':'p1','pts':3,'team':0}}," +
              "{'u':2,'name':'p2','pts':3,'team':0},{'u':3,'name':'p3','pts':1,'team':1},{'u':4,'name':'p4','pts':1,'team':1}],'size':2," +
              "'teams':[{'name':null,'pts':1},{'name':null,'pts':0}]}"),
            Build.LiveCopy(live, Known).Stringify());
        var match = Build.LiveCopy(TournamentDuel(8), Known);
        Assert.Equal(["id", "code", "ranked", "bestOf", "start", "mp", "players", "size", "teams", "tn"], Keys(match));
        Assert.Equal("""[{"id":3,"match":8,"round":"w2","name":"Taça de Inverno 2v2"},{"name":"Fruta da Época","pts":4},11]""",
            JsNode.ArrayOf(match["tn"], match["teams"][1], match["bestOf"]).Stringify());
        var single = Build.LiveCopy(Tournament1v1(3), Known);
        Assert.Equal(
            """{"id":3,"code":"AB3","ranked":false,"bestOf":5,"start":1793736000,"mp":118000003,"players":[{"u":1,"name":"p1","pts":3,"team":0},""" +
            """{"u":2,"name":"p2","pts":1,"team":1}],"size":1,"teams":[{"name":"p1","pts":3},{"name":"p2","pts":1}],"tn":{"id":3,"match":2,"round":"gf","name":"Taça de Inverno"}}""",
            single.Stringify());
        Assert.DoesNotContain(Discord, Build.LiveCopy(live, Known).Stringify() + match.Stringify() + single.Stringify());
        // Left out like a finished one: a bad size, team or tournament tag, a player twice, not two teams.
        Assert.Null(Build.LiveCopy(With(live, ("size", 4)), Known));
        Assert.Null(Build.LiveCopy(With(live, ("teams", Array.Empty<JsNode>())), Known));
        Assert.Null(Build.LiveCopy(With(live, ("tournament", Obj(("id", 3)))), Known));
        Assert.Null(Build.LiveCopy(With(live, ("players", new[] { Member(1, 0, 0), Member(2, 0, 0), Member(3, 1, 0), Member(3, 1, 0) })), Known));
    }

    [Fact]
    public void Team_duels_and_tournament_matches_are_on_the_lists_the_pages_and_their_players_profiles_the_ladder_head_to_head_and_Activity_stay_1v1()
    {
        var ratings = Obj(
            ("1", Obj(("name", "p1"), ("r", 1620), ("rd", 80), ("w", 1), ("l", 0), ("streak", 1), ("peak", 1620))),
            ("2", Obj(("name", "p2"), ("r", 1480), ("rd", 95), ("w", 0), ("l", 1), ("streak", -1), ("peak", 1500))));
        // Newest first: 6 (a 3v3 the site can't show), 5 (2v2, abandoned), 4 (tournament 2v2), 3 (tournament 1v1), 2 (2v2, a
        // forfeit that the bot wrongly calls ranked), 1 (a ranked 1v1).
        var matches = new[]
        {
            Duel(1, ("startedAt", "2026-12-01T20:00:00Z"), ("endedAt", "2026-12-01T20:30:00Z")),
            TeamDuel(2, ("status", "forfeit"), ("ranked", true), ("winnerTeam", 1), ("teams", new[] { Obj(("name", null), ("points", 0)), Obj(("name", null), ("points", 3)) })),
            Tournament1v1(3, ("startedAt", "2026-12-03T20:00:00Z"), ("endedAt", "2026-12-03T20:30:00Z")),
            TournamentDuel(4),
            TeamDuel(5, ("status", "abandoned"), ("players", new[] { Member(3, 0, 1), Member(1, 0, 1), Member(4, 1, 1), Member(2, 1, 1) })),
            TeamDuel(6, ("size", 3), ("players", new[] { Member(1, 0, 3), Member(2, 0, 3), Member(3, 0, 3), Member(4, 1, 1), Member(8, 1, 1), Member(9, 1, 1) })),
        };
        var block = Build.DuelsBlock(Data(ratings, matches, [TeamDuel(7), Duel(8)]), Known);
        var file = block.File;

        Assert.Equal("[[5,2],[4,2],[3,1],[2,2],[1,null]]", Rows(file["recent"].Items, d => d["id"], d => d["size"]));
        Assert.Equal(5, file["total"].Number);
        Assert.Equal(["1", "2", "3", "4", "5"], Keys(block.Pages["duels/0.json"]["duels"]));
        Assert.Equal(3, block.Pages["duels/0.json"]["duels"]["4"]["tn"]["id"].Number);
        Assert.Equal("[[7,2],[8,null]]", Rows(file["live"].Items, d => d["id"], d => d["size"]));
        // The ladder is ratings.json's, as before: team duels put nobody on it.
        Assert.Equal([1.0, 2], file["ladder"].Items.Select(r => r["u"].Number));
        Assert.Equal("""{"live":2,"players":2,"total":5,"leader":1}""", block.Summary.Stringify());
        // The maps a tournament match's teams banned are named beside the ones played.
        string[] maps = ["1001", "1002", "1003", "1004", "1005", "2001", "2002", "2003", "2004", "2005", "2397952", "3920486"];
        Assert.Equal(maps, Keys(file["maps"]));
        Assert.Equal(maps, Keys(block.Pages["duels/0.json"]["maps"]));
        Assert.Equal([2001.0, 2002, 2003, 2004, 2005, 2397952, 3920486, 1001, 1002, 1003, 1004, 1005], block.MapIds);
        Assert.Equal([2001.0, 2002, 2003, 2397952, 3920486, 8], Build.DuelMapIds(Data(JsNode.Object(), [
            TournamentDuel(4), JsNode.NullValue, Obj(("bans", 5)), Obj(("bans", new[] { JsNode.NullValue, Obj(("beatmapId", "7")), Obj(("beatmapId", 8)) })),
        ], [])));

        // Player 1's list: every duel they were in, from their side. A team duel's row has the size, the team-mates and
        // the other team (`opp` is its first player), and the teams' points; a tournament match's has the tournament's id.
        var p1 = block.Profiles[1];
        Assert.Equal(
            Q("{'rating':{'r':1620,'rd':80,'prov':false,'rank':1,'w':1,'l':0,'streak':1,'peak':1620},'recent':[" +
              $"{{'id':5,'t':{Utc(2026, 12, 5, 21, 34)},'opp':4,'s':[3,1],'res':'x','ranked':false,'size':2,'mates':[3],'opps':[4,2]}}," +
              $"{{'id':4,'t':{Utc(2026, 12, 4, 21, 34)},'opp':3,'s':[2,4],'res':'l','ranked':false,'size':2,'mates':[2],'opps':[3,4],'tn':3}}," +
              $"{{'id':3,'t':{Utc(2026, 12, 3, 20, 30)},'opp':2,'s':[3,1],'res':'w','ranked':false,'tn':3}}," +
              $"{{'id':2,'t':{Utc(2026, 12, 2, 21, 34)},'opp':3,'s':[0,3],'res':'l','ranked':false,'ff':1,'size':2,'mates':[2],'opps':[3,4]}}," +
              $"{{'id':1,'t':{Utc(2026, 12, 1, 20, 30)},'opp':2,'s':[3,1],'res':'w','ranked':true,'d':12}}],'h2h':[[2,2,0]]}}"),
            p1.Stringify());
        // Head to head: the two 1v1s (the tournament one counts, as an unranked 1v1 does); no team duel, won or lost.
        Assert.Equal("[[2,2,0]]", p1["h2h"].Stringify());
        // A player with team duels only has a list, no rating and no head-to-head.
        var p3 = block.Profiles[3];
        Assert.Equal(JsKind.Null, p3["rating"].Kind);
        Assert.Equal("[]", p3["h2h"].Stringify());
        Assert.Equal("""[[5,"x",4,[1],[4,2]],[4,"w",1,[4],[1,2]],[2,"w",1,[4],[1,2]]]""",
            Rows(p3["recent"].Items, d => d["id"], d => d["res"], d => d["opp"], d => d["mates"], d => d["opps"]));
        Assert.Equal("[[1,0,2]]", block.Profiles[2]["h2h"].Stringify());
        Assert.False(block.Profiles.ContainsKey(9));

        // Activity: the ranked 1v1 only.
        Assert.Equal($$"""[{"t":{{Utc(2026, 12, 1, 20, 30)}},"k":"duel","u":1,"v":2,"d":1,"sc":[3,1],"r":12}]""", Build.ArrayOf(block.Events).Stringify());
        var everything = file.Stringify() + block.Pages.Stringify() + string.Concat(block.Profiles.Values.Select(p => p.Stringify())) + Build.ArrayOf(block.Events).Stringify();
        Assert.DoesNotContain(Discord, everything);

        // A profile's list stops at ProfileDuels with team duels as with any other.
        var many = Build.DuelsBlock(Data(JsNode.Object(), Enumerable.Range(0, 25).Select(i => TeamDuel(100 + i, ("startedAt", null), ("endedAt", null))), []), Known);
        Assert.Equal(25, many.File["total"].Number);
        Assert.Equal(20, many.Profiles[4]["recent"].Count);
        Assert.Equal(124, many.Profiles[4]["recent"][0]["id"].Number);
        Assert.Equal("[]", many.Profiles[4]["h2h"].Stringify());
    }

    // ---- Edge values: the expected JSON is what tools/lib/duels.mjs gave for the same inputs -----------------------

    [Fact]
    public void Edge_values_round_trim_and_cut_as_JavaScript_does()
    {
        // U+FEFF and U+3000 are JavaScript whitespace and are trimmed; U+0085 isn't (though .NET's Trim takes it).
        var nel = ((char)0x85).ToString();
        var name1 = (char)0xFEFF + nel + "p1" + (char)0x3000;
        // 39 units and a banana: the 40-unit cut leaves its high surrogate alone.
        var name2 = "  " + new string('x', 39) + char.ConvertFromUtf32(0x1F34C) + "  ";
        var duel = JsNode.Parse("""
            {"id":7,"code":"  CODE-THAT-IS-LONGER-THAN-24-UNITS  ","ranked":true,"bestOf":4,"status":"finished",
             "startedAt":"2026-11-03T21:00:00+01:00","endedAt":"2026-11-03T20:30:00","matchId":0,"stars":{"min":5.555,"max":6.999},
             "wager":2.5,"winner":1,
             "players":[{"osuId":1,"points":2.5,"ratingBefore":1500.5,"ratingAfter":1512.49,"rdAfter":109.5},
                        {"osuId":2,"points":-1,"ratingBefore":null,"ratingAfter":1490}],
             "rounds":[{"n":1.5,"beatmapId":11,"stars":6.005,"winner":2,"void":"  ",
                        "scores":[{"osuId":2,"score":1.5,"acc":98.125,"combo":-3,"misses":2,"passed":0},{"osuId":3,"score":1}]},
                       {"n":2,"beatmapId":"12","winner":1},
                       {"n":3,"beatmapId":13,"mods":"DT","winner":1,"void":" Lag ","scores":{"osuId":1}}]}
            """);
        duel["players"][0].Set("name", name1);
        duel["players"][1].Set("name", name2);
        Assert.Equal(
            Q("{'id':7,'code':'CODE-THAT-IS-LONGER-THAN','ranked':true,'bestOf':null,'status':'finished','start':1793736000,'end':1793737800," +
              "'mp':null,'stars':[5.56,7],'wager':null,'winner':1,'players':[{'u':1,'name':'" + nel + "p1','pts':0,'before':1501,'after':1512," +
              "'rd':110},{'u':2,'name':'" + new string('x', 39) + "BACKSLASHud83c','pts':0}],'rounds':[{'n':null,'map':11,'stars':6.01,'mods':null,'winner':2," +
              "'void':null,'scores':[{'u':2,'score':0,'acc':98.13,'combo':0,'miss':2,'pass':true}]},{'n':3,'map':13,'stars':null,'mods':'DT','winner':null," +
              "'void':'Lag','scores':[]}]}").Replace("BACKSLASH", "\\"),
            Build.DuelCopy(duel, Known).Node.Stringify());

        var block = Build.DuelsBlock(Data(JsNode.Parse("""
            {"1":{"r":-1.5,"w":1},
             "2":{"name":" two ","r":1620.5,"rd":109.4,"w":1,"l":0,"streak":1.5,"peak":1600,"lastAt":"nope"},
             "3":{"r":1620.5,"rd":109.6,"w":1,"l":0,"peak":1700},
             "4":{"r":1620.5,"rd":80,"w":0.5,"l":2},
             "04":{"r":1700,"rd":80,"w":1,"l":0},
             "x":{"r":1,"w":1}}
            """), [], JsNode.Parse("""
            [{"id":8,"players":[{"osuId":1},{"osuId":2}],"startedAt":"2026-11-05T09:00:00Z"},
             {"id":9,"players":[{"osuId":3},{"osuId":4}],"startedAt":"2026-11-05T09:00:00Z"},
             {"id":10,"players":[{"osuId":1},{"osuId":3}]}]
            """).Items), Known);
        // Halves round up (1620.5 → 1621, -1.5 → -1); 109.6 rounds to 110, provisional; "04" is player 4 again.
        Assert.Equal(
            Q("[{'u':4,'name':'#4','r':1700,'rd':80,'w':1,'l':0,'streak':0,'peak':1700,'last':null,'prov':false,'rank':1}," +
              "{'u':2,'name':'two','r':1621,'rd':109,'w':1,'l':0,'streak':0,'peak':1621,'last':null,'prov':false,'rank':2}," +
              "{'u':4,'name':'#4','r':1621,'rd':80,'w':0,'l':2,'streak':0,'peak':1621,'last':null,'prov':false,'rank':3}," +
              "{'u':3,'name':'#3','r':1621,'rd':110,'w':1,'l':0,'streak':0,'peak':1700,'last':null,'prov':true,'rank':null}," +
              "{'u':1,'name':'#1','r':-1,'rd':350,'w':1,'l':0,'streak':0,'peak':0,'last':null,'prov':true,'rank':null}]"),
            block.File["ladder"].Stringify());
        // The same start: the higher id first; no start last.
        Assert.Equal(
            Q("[{'id':9,'code':null,'ranked':false,'bestOf':null,'start':1793869200,'mp':null,'players':[{'u':3,'name':'#3','pts':0},{'u':4,'name':'#4','pts':0}]}," +
              "{'id':8,'code':null,'ranked':false,'bestOf':null,'start':1793869200,'mp':null,'players':[{'u':1,'name':'#1','pts':0},{'u':2,'name':'#2','pts':0}]}," +
              "{'id':10,'code':null,'ranked':false,'bestOf':null,'start':null,'mp':null,'players':[{'u':1,'name':'#1','pts':0},{'u':3,'name':'#3','pts':0}]}]"),
            block.File["live"].Stringify());
        // A player on the ladder twice keeps the later row on their profile.
        Assert.Equal("""{"rating":{"r":1621,"rd":80,"prov":false,"rank":3,"w":0,"l":2,"streak":0,"peak":1621},"recent":[],"h2h":[]}""", block.Profiles[4].Stringify());
        Assert.Equal("""{"rating":{"r":-1,"rd":350,"prov":true,"rank":null,"w":1,"l":0,"streak":0,"peak":0},"recent":[],"h2h":[]}""", block.Profiles[1].Stringify());
        Assert.Equal("""{"live":3,"players":5,"total":0,"leader":4}""", block.Summary.Stringify());
    }

    [Fact]
    public void Duel_files_hold_a_hundred_ids_and_list_past_the_array_index_range_as_inserted()
    {
        Assert.Equal("duels/0.json", Rules.DuelFile(99));
        Assert.Equal("duels/1.json", Rules.DuelFile(100));
        Assert.Equal("duels/42949672.json", Rules.DuelFile(4294967296));
        // Newest first: 4294967296, 4294967294, 4294967295. 4294967294 is the last array-index key, so it's listed first;
        // the others in the order they were added.
        var block = Build.DuelsBlock(Data(JsNode.Object(), [
            Duel(4294967295L, ("startedAt", "2026-11-01T20:00:00Z"), ("endedAt", "2026-11-01T20:30:00Z")),
            Duel(4294967294L, ("startedAt", "2026-11-02T20:00:00Z"), ("endedAt", "2026-11-02T20:30:00Z")),
            Duel(4294967296L, ("startedAt", "2026-11-03T20:00:00Z"), ("endedAt", "2026-11-03T20:30:00Z")),
        ], []), Known);
        Assert.Equal(["duels/42949672.json"], Keys(block.Pages));
        Assert.Equal(["4294967294", "4294967296", "4294967295"], Keys(block.Pages["duels/42949672.json"]["duels"]));
    }

    // ---- completion.json's years (completion.test.mjs) -----------------------------------------------------------

    [Fact]
    public void Each_ranked_year_gets_its_total_and_clears_oldest_first_a_map_without_a_ranked_date_is_only_in_the_totals()
    {
        var years = Build.CompletionYears([
            (JsDate.IsoTime("2014-03-01T00:00:00Z"), false), (JsDate.IsoTime("2014-12-31T23:00:00Z"), true),
            (JsDate.IsoTime("2021-06-01T00:00:00Z"), true), (double.NaN, true),
        ]);
        Assert.Equal("[[2014,2,1],[2021,1,1]]", years.Stringify());
    }
}
