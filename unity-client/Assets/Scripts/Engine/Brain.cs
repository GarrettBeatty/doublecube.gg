using System.IO;

namespace DoubleCube.Engine
{
    /// <summary>
    /// What the engine has learned: one network for when the players can still hit each other,
    /// and one for the race afterwards. It never changes while playing, so threads can share it.
    /// </summary>
    public sealed class Brain
    {
        private const int FileMark = 0x31454344; // "DCE1"

        public readonly Network Contact;
        public readonly Network Race;

        public Brain(Network contact, Network race)
        {
            Contact = contact;
            Race = race;
        }

        public byte[] ToBytes()
        {
            using (var stream = new MemoryStream())
            using (var writer = new BinaryWriter(stream))
            {
                writer.Write(FileMark);
                Contact.Save(writer);
                Race.Save(writer);
                writer.Flush();
                return stream.ToArray();
            }
        }

        public static Brain FromBytes(byte[] bytes)
        {
            using (var reader = new BinaryReader(new MemoryStream(bytes)))
            {
                if (reader.ReadInt32() != FileMark) throw new InvalidDataException("Not an engine file.");
                Network contact = Network.Load(reader);
                return new Brain(contact, Network.Load(reader));
            }
        }
    }
}
