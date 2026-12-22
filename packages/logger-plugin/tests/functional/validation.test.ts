import { describe, it, expect } from "vitest";

import { loggerPluginFactory } from "@real-router/logger-plugin";

describe("loggerPluginFactory — option validation", () => {
  it("should accept undefined options", () => {
    expect(() => {
      loggerPluginFactory();
    }).not.toThrow();
  });

  it("should accept empty options object", () => {
    expect(() => {
      loggerPluginFactory({});
    }).not.toThrow();
  });

  it("should accept all valid options", () => {
    expect(() => {
      loggerPluginFactory({
        level: "all",
        context: "my-router",
        showTiming: true,
        showParamsDiff: false,
        usePerformanceMarks: true,
      });
    }).not.toThrow();
  });

  it("should throw TypeError for non-object options", () => {
    expect(() => {
      loggerPluginFactory("string" as never);
    }).toThrow(TypeError);
    expect(() => {
      loggerPluginFactory(42 as never);
    }).toThrow(TypeError);
    expect(() => {
      loggerPluginFactory(true as never);
    }).toThrow(TypeError);
  });

  it("should throw TypeError for null options", () => {
    expect(() => {
      loggerPluginFactory(null as never);
    }).toThrow(TypeError);
    expect(() => {
      loggerPluginFactory(null as never);
    }).toThrow("Options must be an object");
  });

  describe("level", () => {
    it.each(["all", "transitions", "errors", "none"] as const)(
      "should accept valid level '%s'",
      (level) => {
        expect(() => {
          loggerPluginFactory({ level });
        }).not.toThrow();
      },
    );

    it("should throw TypeError for invalid level", () => {
      expect(() => {
        loggerPluginFactory({ level: "verbose" as never });
      }).toThrow(TypeError);
      expect(() => {
        loggerPluginFactory({ level: "verbose" as never });
      }).toThrow('Invalid level: "verbose"');
    });

    it("should list valid levels in error message", () => {
      expect(() => {
        loggerPluginFactory({ level: "bad" as never });
      }).toThrow("Expected: all, transitions, errors, none");
    });
  });

  describe("context", () => {
    it("should accept valid non-empty string", () => {
      expect(() => {
        loggerPluginFactory({ context: "my-router" });
      }).not.toThrow();
    });

    it("should throw TypeError for empty string", () => {
      expect(() => {
        loggerPluginFactory({ context: "" });
      }).toThrow(TypeError);
      expect(() => {
        loggerPluginFactory({ context: "" });
      }).toThrow('"context" must be a non-empty string');
    });

    it("should throw TypeError for non-string", () => {
      expect(() => {
        loggerPluginFactory({ context: 42 as never });
      }).toThrow(TypeError);
    });
  });

  describe("boolean options", () => {
    it("should throw TypeError for non-boolean showTiming", () => {
      expect(() => {
        loggerPluginFactory({ showTiming: "yes" as never });
      }).toThrow(TypeError);
      expect(() => {
        loggerPluginFactory({ showTiming: "yes" as never });
      }).toThrow('"showTiming" must be a boolean');
    });

    it("should throw TypeError for non-boolean showParamsDiff", () => {
      expect(() => {
        loggerPluginFactory({ showParamsDiff: "yes" as never });
      }).toThrow(TypeError);
      expect(() => {
        loggerPluginFactory({ showParamsDiff: "yes" as never });
      }).toThrow('"showParamsDiff" must be a boolean');
    });

    it("should throw TypeError for non-boolean usePerformanceMarks", () => {
      expect(() => {
        loggerPluginFactory({ usePerformanceMarks: "yes" as never });
      }).toThrow(TypeError);
      expect(() => {
        loggerPluginFactory({ usePerformanceMarks: "yes" as never });
      }).toThrow('"usePerformanceMarks" must be a boolean');
    });

    it("should accept boolean values", () => {
      expect(() => {
        loggerPluginFactory({ showTiming: false });
      }).not.toThrow();
      expect(() => {
        loggerPluginFactory({ showParamsDiff: true });
      }).not.toThrow();
      expect(() => {
        loggerPluginFactory({ usePerformanceMarks: false });
      }).not.toThrow();
    });
  });

  describe("error prefix", () => {
    it("should include [@real-router/logger-plugin] prefix in error messages", () => {
      expect(() => {
        loggerPluginFactory(null as never);
      }).toThrow("[@real-router/logger-plugin]");
    });
  });
});
