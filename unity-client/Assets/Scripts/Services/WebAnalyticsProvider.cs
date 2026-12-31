#if UNITY_WEBGL && !UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace DoubleCube.Services
{
    /// <summary>
    /// Hands events to the page the game runs on, because the Firebase package for Unity doesn't support browsers.
    /// Where the page has no analytics set up, it does nothing.
    /// </summary>
    public sealed class WebAnalyticsProvider : IAnalyticsProvider
    {
        [DllImport("__Internal")]
        private static extern int OB_Analytics_IsAvailable();

        [DllImport("__Internal")]
        private static extern void OB_Analytics_SetEnabled(int enabled);

        [DllImport("__Internal")]
        private static extern void OB_Analytics_Log(string name, string parametersJson);

        public bool IsAvailable => OB_Analytics_IsAvailable() == 1;

        public void Initialize()
        {
        }

        public void SetEnabled(bool enabled) => OB_Analytics_SetEnabled(enabled ? 1 : 0);

        public void LogEvent(string name, Dictionary<string, object> parameters = null)
        {
            OB_Analytics_Log(name, ToJson(parameters));
        }

        private static string ToJson(Dictionary<string, object> parameters)
        {
            var json = new StringBuilder("{");
            if (parameters != null)
            {
                foreach (KeyValuePair<string, object> entry in parameters)
                {
                    if (json.Length > 1) json.Append(',');
                    AppendText(json, entry.Key);
                    json.Append(':');
                    if (entry.Value is int number) json.Append(number.ToString(CultureInfo.InvariantCulture));
                    else AppendText(json, Convert.ToString(entry.Value, CultureInfo.InvariantCulture));
                }
            }
            return json.Append('}').ToString();
        }

        private static void AppendText(StringBuilder json, string text)
        {
            json.Append('"');
            foreach (char c in text)
            {
                if (c == '"' || c == '\\') json.Append('\\').Append(c);
                else if (c < ' ') json.Append(' ');
                else json.Append(c);
            }
            json.Append('"');
        }
    }
}
#endif
