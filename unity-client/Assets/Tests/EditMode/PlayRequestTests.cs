using DoubleCube.Core;
using DoubleCube.Engine;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class PlayRequestTests
    {
        [TestCase("https://doublecube.gg/play", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=local", WebMode.Local)]
        [TestCase("https://doublecube.gg/play?mode=opponent", WebMode.Opponent)]
        [TestCase("https://doublecube.gg/play?mode=resume", WebMode.Resume)]
        [TestCase("https://doublecube.gg/play?mode=profile", WebMode.Profile)]
        [TestCase("https://doublecube.gg/play?utm_source=x&mode=puzzle#top", WebMode.Puzzle)]
        [TestCase("https://doublecube.gg/play?mode=nonsense", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=3", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?mode=", WebMode.Any)]
        [TestCase("https://doublecube.gg/play?invite=ABC234", WebMode.Any)]
        [TestCase("", WebMode.Any)]
        [TestCase(null, WebMode.Any)]
        public void FromUrl_ReadsTheMode(string url, WebMode expected)
        {
            Assert.AreEqual(expected, PlayRequest.FromUrl(url).Mode);
        }

        [Test]
        public void FromUrl_ReadsTheChoices()
        {
            PlayRequest request = PlayRequest.FromUrl("https://doublecube.gg/play?mode=computer&level=3&length=5");
            Assert.AreEqual(WebMode.Computer, request.Mode);
            Assert.AreEqual(2, request.Level);
            Assert.AreEqual(5, request.Length);
            Assert.AreEqual("cube", PlayRequest.FromUrl("/play?mode=learn&lesson=cube").Lesson);
        }

        [TestCase("1798813498", 1798813498L)]
        [TestCase("0", null)]
        [TestCase("last", null)]
        public void FromUrl_ReadsWhichGame(string game, long? expected)
        {
            PlayRequest request = PlayRequest.FromUrl("/play?mode=history&game=" + game);
            Assert.AreEqual(WebMode.History, request.Mode);
            Assert.AreEqual(expected, request.Game);
        }

        [TestCase("4")]
        [TestCase("-1")]
        [TestCase("many")]
        public void FromUrl_LeavesOutLengthsThatDontExist(string length)
        {
            Assert.IsNull(PlayRequest.FromUrl("/play?mode=local&length=" + length).Length);
        }

        [TestCase("0")]
        [TestCase("6")]
        [TestCase("hard")]
        public void FromUrl_LeavesOutLevelsThatDontExist(string level)
        {
            Assert.IsNull(PlayRequest.FromUrl("/play?mode=computer&level=" + level).Level);
        }

        [TestCase("pip", 0)]
        [TestCase("marlow", 1)]
        [TestCase("odette", 2)]
        [TestCase("Bastian", 3)]
        [TestCase("professor", 4)]
        [TestCase("nobody", null)]
        public void FromUrl_StillKnowsTheFormerNames(string name, int? level)
        {
            Assert.AreEqual(level, PlayRequest.FromUrl("/play?mode=computer&opponent=" + name).Level);
        }

        [Test]
        public void EveryLevelHasAnOpponent()
        {
            Assert.AreEqual(ComputerLevel.Count, Opponent.All.Length);
            Assert.AreSame(Opponent.Strongest, Opponent.All[ComputerLevel.Count - 1]);
        }
    }
}
