using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using PtCatch.Engine.Js;
using SkiaSharp;

namespace PtCatch.Engine.Osu;

/// <summary>
/// The colour each player's avatar and each map's cover is mostly made of, published as player-tones.json and
/// set-tones.json (tools/lib/tones.mjs). A map's page and a player's profile take it for their greys. A tone is one of 24
/// hues at one of three strengths, or 0 for a picture that's mostly grey. The avatars are the thumbnails already made.
/// The covers are osu!'s smallest, from its image CDN and not its API: each set once, never again, and no more than
/// <see cref="MaxCovers"/> an export, the maps people open most first.
/// </summary>
public static class Tones
{
    public const int MaxCovers = 150;
    private const int Parallel = 4;
    /// <summary>After this many failures in a run osu!'s CDN is left alone until the next one.</summary>
    private const int MaxFailed = 8;
    private const int Grid = 32;

    public sealed class Result
    {
        public readonly Dictionary<int, int> Players = new();
        public readonly Dictionary<int, int> Sets = new();
        public JsNode State;
        public int Avatars;
        public int Covers;
        public int Failed;
        public int Left;
    }

    private static readonly double[] Linear = Enumerable.Range(0, 256)
        .Select(i => i / 255.0 <= 0.04045 ? i / 255.0 / 12.92 : Math.Pow((i / 255.0 + 0.055) / 1.055, 2.4)).ToArray();

    /// <summary>
    /// The tone of a picture (toneOf in tones.mjs), from 32×32 of its pixels: the hue the most colour falls on, and how
    /// strong it is there. <paramref name="pixel"/> gives a pixel's red, green, blue and alpha.
    /// </summary>
    public static int ToneOf(int width, int height, Func<int, int, (byte R, byte G, byte B, byte A)> pixel)
    {
        var weight = new double[24];
        var strength = new double[24];
        var all = 0.0;
        for (var y = 0; y < Grid; y++)
        {
            for (var x = 0; x < Grid; x++)
            {
                var (red, green, blue, alpha) = pixel((int)Math.Floor((x + 0.5) * width / Grid), (int)Math.Floor((y + 0.5) * height / Grid));
                if (alpha < 128)
                {
                    continue;
                }
                double r = Linear[red], g = Linear[green], b = Linear[blue];
                var l = Math.Cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
                var m = Math.Cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
                var s = Math.Cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
                var light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
                var u = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
                var v = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
                var chroma = Math.Sqrt(u * u + v * v);
                // Near-black, near-white and grey pixels have no hue worth counting.
                if (light <= 0.2 || light >= 0.95 || chroma <= 0.035)
                {
                    continue;
                }
                var bin = (int)Math.Floor((Math.Atan2(v, u) * 180 / Math.PI + 360) % 360 / 15) % 24;
                weight[bin] += chroma;
                strength[bin] += chroma * chroma;
                all += chroma;
            }
        }
        if (all < 5.5)
        {
            return 0;
        }
        var best = 0;
        var most = -1.0;
        for (var k = 0; k < 24; k++)
        {
            var near = weight[(k + 23) % 24] * 0.6 + weight[k] + weight[(k + 1) % 24] * 0.6;
            if (near > most)
            {
                best = k;
                most = near;
            }
        }
        var mean = weight[best] > 0 ? strength[best] / weight[best] : 0;
        return 1 + best * 3 + (mean < 0.06 ? 0 : mean < 0.1 ? 1 : 2);
    }

    /// <summary>The tone of an encoded picture; an animated one's first frame.</summary>
    public static int ToneOf(byte[] input)
    {
        using var bitmap = SKBitmap.Decode(input) ?? throw new InvalidDataException("not an image osu! sent");
        return ToneOf(bitmap.Width, bitmap.Height, (x, y) =>
        {
            var c = bitmap.GetPixel(x, y);
            return (c.Red, c.Green, c.Blue, c.Alpha);
        });
    }

    /// <summary>Tones by id as a file: the ids as steps from the one before, and a character each.</summary>
    public static JsNode Pack(Dictionary<int, int> tones)
    {
        var ids = JsNode.Array(tones.Count);
        var chars = new char[tones.Count];
        var before = 0;
        var at = 0;
        foreach (var id in tones.Keys.OrderBy(id => id))
        {
            ids.Add(id - before);
            before = id;
            chars[at++] = (char)(48 + tones[id]);
        }
        return JsNode.Object().Set("ids", ids).Set("tones", new string(chars));
    }

    /// <summary>
    /// Brings the tones up to date (updateTones in tones.mjs). <paramref name="sets"/> are the set ids in the order to
    /// fetch them, <paramref name="state"/> the previous run's { players: { id: [hash, tone] }, sets: { id: tone } }.
    /// Without <paramref name="http"/> (--offline) only what the state knows is kept. Never throws for a picture: one
    /// that can't be had is tried again next time, and a set without a cover has no tone.
    /// </summary>
    public static async Task<Result> Update(IReadOnlyList<(int Id, string Hash, byte[] Bytes)> avatars, IReadOnlyList<int> sets, JsNode state,
        HttpClient http, Action<string> log)
    {
        var result = new Result();
        var players = JsNode.Object();
        foreach (var (id, hash, bytes) in avatars)
        {
            var entry = state["players"][id.ToString()];
            if (http != null && entry[0].Text != hash)
            {
                try
                {
                    entry = JsNode.ArrayOf(JsNode.Str(hash), JsNode.Num(ToneOf(bytes)));
                    result.Avatars++;
                }
                catch (InvalidDataException e)
                {
                    log?.Invoke($"  avatar {id} has no colour: {e.Message}");
                }
            }
            if (entry.IsArray)
            {
                players.Set(id.ToString(), entry);
                result.Players[id] = (int)entry[1].Number;
            }
        }

        var known = new Dictionary<int, int>();
        foreach (var (id, tone) in state["sets"].Props)
        {
            known[int.Parse(id)] = (int)tone.Number;
        }
        var due = sets.Where(id => !known.ContainsKey(id)).ToList();
        var batch = http != null ? due.Take(MaxCovers).ToList() : [];
        var gate = new object();
        var cursor = -1;
        async Task Worker()
        {
            while (Volatile.Read(ref result.Failed) < MaxFailed)
            {
                var at = Interlocked.Increment(ref cursor);
                if (at >= batch.Count)
                {
                    return;
                }
                var id = batch[at];
                try
                {
                    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                    using var response = await http.GetAsync($"https://assets.ppy.sh/beatmaps/{id}/covers/list.jpg", timeout.Token);
                    var none = response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden;
                    if (!none && !response.IsSuccessStatusCode)
                    {
                        throw new HttpRequestException($"HTTP {(int)response.StatusCode}");
                    }
                    var tone = none ? 0 : ToneOf(await response.Content.ReadAsByteArrayAsync(timeout.Token));
                    lock (gate)
                    {
                        known[id] = tone;
                        result.Covers++;
                    }
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException or InvalidDataException)
                {
                    log?.Invoke($"  cover {id}: {e.Message} (tried again next time)");
                    Interlocked.Increment(ref result.Failed);
                }
            }
        }
        await Task.WhenAll(Enumerable.Range(0, Math.Min(Parallel, batch.Count)).Select(_ => Worker()));
        result.Left = due.Count(id => !known.ContainsKey(id));
        foreach (var id in sets)
        {
            if (known.TryGetValue(id, out var tone))
            {
                result.Sets[id] = tone;
            }
        }
        var knownSets = JsNode.Object();
        foreach (var id in known.Keys.OrderBy(id => id))
        {
            knownSets.Set(id.ToString(), known[id]);
        }
        result.State = JsNode.Object().Set("players", players).Set("sets", knownSets);
        return result;
    }
}
