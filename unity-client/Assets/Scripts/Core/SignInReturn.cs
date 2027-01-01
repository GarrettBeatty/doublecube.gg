using System;
using System.Text.RegularExpressions;

namespace DoubleCube.Core
{
    /// <summary>
    /// How signing in went, which the browser brings back from the provider at the end of the page's address, such as
    /// /play#sign-in=CODE. The code only works together with the ticket of the game that asked.
    /// </summary>
    public sealed class SignInReturn
    {
        private const string Marker = "#sign-in=";

        /// <summary>Null when the player isn't signed in, because they turned back or something went wrong.</summary>
        public string Code { get; private set; }

        /// <summary>Null when the address isn't about signing in.</summary>
        public static SignInReturn FromUrl(string url)
        {
            int start = url?.IndexOf(Marker, StringComparison.Ordinal) ?? -1;
            if (start < 0) return null;
            string outcome = url.Substring(start + Marker.Length);
            return new SignInReturn { Code = Regex.IsMatch(outcome, @"\A[\w-]{20,100}\z", RegexOptions.ECMAScript) ? outcome : null };
        }
    }
}
