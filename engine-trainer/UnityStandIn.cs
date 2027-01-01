namespace UnityEngine
{
    /// <summary>The little of Unity that recorded games mention. The trainer never reads or writes them this way.</summary>
    internal static class JsonUtility
    {
        public static string ToJson(object value) => throw new System.NotSupportedException();
        public static T FromJson<T>(string json) => throw new System.NotSupportedException();
    }
}
