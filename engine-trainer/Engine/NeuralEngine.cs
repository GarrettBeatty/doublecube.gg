namespace DoubleCube.Engine
{
    /// <summary>DoubleCube's own engine: neural networks that learned by playing themselves, plus looking ahead.</summary>
    public sealed class NeuralEngine : IEngine
    {
        private readonly Brain _brain;

        public string Name => "DoubleCube";

        public NeuralEngine(Brain brain)
        {
            _brain = brain;
        }

        public IAnalyst CreateAnalyst()
        {
            return new TurnAnalyzer(_brain);
        }
    }
}
