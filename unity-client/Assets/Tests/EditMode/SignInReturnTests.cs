using DoubleCube.Core;
using NUnit.Framework;

namespace DoubleCube.Tests
{
    public class SignInReturnTests
    {
        private const string Code = "q3Zr-8_fJk2LmN0pQrStUvWxYz0123456789AbCdEfG";

        [TestCase("https://doublecube.gg/play#sign-in=" + Code, Code)]
        [TestCase("https://doublecube.gg/play?mode=profile#sign-in=" + Code, Code)]
        [TestCase("https://doublecube.gg/play#sign-in=failed", null)]
        [TestCase("https://doublecube.gg/play#sign-in=", null)]
        [TestCase("https://doublecube.gg/play#sign-in=" + Code + "&x=1", null)]
        public void FromUrl_ReadsHowItWent(string url, string code)
        {
            SignInReturn back = SignInReturn.FromUrl(url);
            Assert.IsNotNull(back);
            Assert.AreEqual(code, back.Code);
        }

        [TestCase("https://doublecube.gg/play")]
        [TestCase("https://doublecube.gg/play?sign-in=" + Code)]
        [TestCase("https://doublecube.gg/j/ABCD2345#top")]
        [TestCase("")]
        [TestCase(null)]
        public void FromUrl_IsNullForOtherAddresses(string url)
        {
            Assert.IsNull(SignInReturn.FromUrl(url));
        }

        [Test]
        public void PlayRequest_IgnoresIt()
        {
            Assert.AreEqual(WebMode.Any, PlayRequest.FromUrl("https://doublecube.gg/play#sign-in=" + Code).Mode);
        }
    }
}
