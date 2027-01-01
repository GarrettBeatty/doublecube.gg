using DoubleCube.Core;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class InviteCodeTests
    {
        [TestCase("ABC234", "ABC234")]
        [TestCase("abcd-2345", "ABCD2345")]
        [TestCase("https://doublecube.gg/j/ABCD2345/2", "ABCD2345")]
        [TestCase(" abc-234 ", "ABC234")]
        [TestCase("https://doublecube.gg/j/ABC234", "ABC234")]
        [TestCase("https://doublecube.gg/j/abc234/?utm=x#top", "ABC234")]
        [TestCase("ABC23", null)]
        [TestCase("ABC2345", null)]
        [TestCase("ABCI01", null)]
        [TestCase("https://doublecube.gg/j/", null)]
        [TestCase("", null)]
        [TestCase(null, null)]
        public void Parse_AcceptsCodesAndLinks(string text, string expected)
        {
            Assert.AreEqual(expected, InviteCode.Parse(text));
        }

        [Test]
        public void FromLink_ReadsInvitePagesOnly()
        {
            Assert.AreEqual("ABC234", InviteCode.FromLink("https://doublecube.gg/?invite=ABC234"));
            Assert.IsNull(InviteCode.FromLink("https://doublecube.gg/"));
            Assert.IsNull(InviteCode.FromLink(""));
        }

        [TestCase("https://doublecube.gg/j/ABCD2345/2", 2)]
        [TestCase("https://doublecube.gg/play?invite=ABCD2345/12", 12)]
        [TestCase("https://doublecube.gg/j/ABCD2345/2?utm=x", 2)]
        [TestCase("https://doublecube.gg/j/ABCD2345", 0)]
        [TestCase("https://doublecube.gg/j/ABCD2345/", 0)]
        [TestCase("https://doublecube.gg/j/ABCD2345/x", 0)]
        [TestCase("ABCD2345", 0)]
        [TestCase(null, 0)]
        public void GameNumberFromLink_IsZeroForTheMatchItself(string link, int expected)
        {
            Assert.AreEqual(expected, InviteCode.GameNumberFromLink(link));
        }

        [Test]
        public void GamePath_IsOnlyThereForPermanentCodes()
        {
            Assert.AreEqual("ABCD2345/3", InviteCode.GamePath("ABCD2345:3"));
            Assert.IsNull(InviteCode.GamePath("c5bd29fe-2272-4bb5-80a7-6b0b49806f94:1"));
            Assert.IsNull(InviteCode.GamePath(null));
        }

        [Test]
        public void ToLink_CanBeReadBack()
        {
            string link = InviteCode.ToLink("https://doublecube.gg/", "ABC234");
            Assert.AreEqual("https://doublecube.gg/j/ABC234", link);
            Assert.AreEqual("ABC234", InviteCode.FromLink(link));
        }
    }
}
