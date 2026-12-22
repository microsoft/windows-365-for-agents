// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

using Microsoft.W365APlaygroundAgent.Agent;
using Xunit;

namespace Microsoft.W365APlaygroundAgent.Tests;

public class PlaygroundAgentGreetingTests
{
    [Theory]
    [InlineData(0, "Hi! What can I help you with today?")]
    [InlineData(1, "Hello! What would you like to work on together?")]
    [InlineData(2, "Hi there! How can I help?")]
    public void WelcomeMessageUsesRandomSelection(int index, string expected)
    {
        Assert.Equal(expected, PlaygroundAgent.GetWelcomeMessage(new FixedRandom(index)));
    }

    [Theory]
    [InlineData(0, "Thanks for adding me! I'm here whenever you need a hand.")]
    [InlineData(1, "Hi! Thanks for bringing me on board. What can I help you with?")]
    [InlineData(2, "Glad to be here! Let me know what you'd like to work on.")]
    public void HireMessageUsesRandomSelection(int index, string expected)
    {
        Assert.Equal(expected, PlaygroundAgent.GetHireMessage(new FixedRandom(index)));
    }

    private sealed class FixedRandom(int index) : Random
    {
        public override int Next(int maxValue)
        {
            Assert.Equal(3, maxValue);
            return index;
        }
    }
}
