// Infra smoke test (task 2.5): proves the jest-expo + @testing-library/react-native
// harness itself works (renders a bare React Native component) before any
// real feature test is written on top of it. See task 2.5's report for the
// established `npm test` command and stack decision, reused by tasks
// 3.3/3.4/4.3/5.
import { Text, View } from "react-native";
import { render, screen } from "@testing-library/react-native";

function Placeholder() {
  return (
    <View>
      <Text testID="smoke-text">hello</Text>
    </View>
  );
}

test("jest-expo + @testing-library/react-native render a basic RN component", () => {
  render(<Placeholder />);
  expect(screen.getByTestId("smoke-text").props.children).toBe("hello");
});
