export default {
  test: {
    testTimeout: 30000,
    coverage: {
      thresholds: { lines: 85, functions: 85, statements: 85 },
      include: ["packages/core/src/**/*.ts"],
    },
  },
};
