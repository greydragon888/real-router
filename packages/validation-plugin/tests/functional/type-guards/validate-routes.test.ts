import { createRouter } from "@real-router/core";
import { getRoutesApi } from "@real-router/core/api";
import { describe, it, expect } from "vitest";

import { validationPlugin } from "@real-router/validation-plugin";

/**
 * The plugin's route-name rule, asked through the doors that hand it the
 * caller's name: `getRoutesApi(router).has` and `router.canNavigateTo`. Each
 * refusal names the door it came from.
 */
const router = ((): ReturnType<typeof createRouter> => {
  const built = createRouter([{ name: "home", path: "/home" }]);

  built.usePlugin(validationPlugin());

  return built;
})();

const DOORS = {
  hasRoute: (name: unknown) => getRoutesApi(router).has(name as string),
  canNavigateTo: (name: unknown) => router.canNavigateTo(name as string),
} as const;

function judgeName(name: unknown, door: keyof typeof DOORS): void {
  DOORS[door](name);
}

describe("Route Validators", () => {
  describe("isRouteName", () => {
    const methodName = "hasRoute";

    describe("Type validation", () => {
      it("should throw TypeError for non-string values", () => {
        const nonStringValues = [
          { value: null, type: "object" },
          { value: undefined, type: "undefined" },
          { value: 123, type: "number" },
          { value: true, type: "boolean" },
          { value: {}, type: "object" },
          { value: [], type: "object" },
          { value: Symbol("test"), type: "symbol" },
          { value: () => {}, type: "function" },
        ];

        nonStringValues.forEach(({ value, type }) => {
          expect(() => {
            judgeName(value, methodName);
          }).toThrow(TypeError);
          expect(() => {
            judgeName(value, methodName);
          }).toThrow(
            `[router.${methodName}] Route name must be a string, got ${type}`,
          );
        });
      });

      it("should not throw for valid string values", () => {
        expect(() => {
          judgeName("validRoute", methodName);
        }).not.toThrow();
      });
    });

    describe("Empty and whitespace validation", () => {
      it("should accept empty string (root node)", () => {
        expect(() => {
          judgeName("", methodName);
        }).not.toThrow();
      });

      it("should throw for strings with only whitespace", () => {
        const whitespaceStrings = [
          " ",
          "  ",
          "\t",
          "\n",
          "\r",
          "\f",
          "   \t\n\r\f   ",
        ];

        whitespaceStrings.forEach((str) => {
          expect(() => {
            judgeName(str, methodName);
          }).toThrow(
            `[router.${methodName}] Route name cannot contain only whitespace`,
          );
        });
      });
    });

    describe("Length validation", () => {
      it("should accept routes up to MAX_ROUTE_NAME_LENGTH", () => {
        const maxLengthRoute = "a".repeat(10_000);

        expect(() => {
          judgeName(maxLengthRoute, methodName);
        }).not.toThrow();
      });

      it("should throw for routes exceeding MAX_ROUTE_NAME_LENGTH", () => {
        const tooLongRoute = "a".repeat(10_001);

        expect(() => {
          judgeName(tooLongRoute, methodName);
        }).toThrow(TypeError);
        expect(() => {
          judgeName(tooLongRoute, methodName);
        }).toThrow(
          `[router.${methodName}] Route name exceeds maximum length of 10000 characters. This is a technical safety limit.`,
        );
      });
    });

    describe("System routes (@@prefix)", () => {
      it("should bypass validation for system routes", () => {
        const systemRoutes = [
          "@@router/UNKNOWN_ROUTE",
          "@@system/internal",
          "@@..invalid..normally",
          "@@123-starts-with-number",
          "@@.starts.with.dot",
          "@@ends.with.dot.",
          "@@has..consecutive..dots",
          "@@has spaces and special chars!@#$%",
        ];

        systemRoutes.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).not.toThrow();
        });
      });

      it("should not treat @ as system route", () => {
        expect(() => {
          judgeName("@notSystem", methodName);
        }).toThrow();
        expect(() => {
          judgeName("@", methodName);
        }).toThrow();
      });
    });

    describe("Dot pattern validation", () => {
      it("should throw for routes starting with dot", () => {
        const routesStartingWithDot = [".users", ".profile", ".admin.panel"];

        routesStartingWithDot.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(TypeError);
        });
      });

      it("should throw for routes ending with dot", () => {
        const routesEndingWithDot = ["users.", "profile.", "admin.panel."];

        routesEndingWithDot.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(TypeError);
        });
      });

      it("should throw for routes with consecutive dots", () => {
        const routesWithConsecutiveDots = [
          "users..profile",
          "admin...panel",
          "a..b..c",
          "test....route",
        ];

        routesWithConsecutiveDots.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(TypeError);
        });
      });

      it("should accept routes with single dots as separators", () => {
        const validDottedRoutes = [
          "users.profile",
          "admin.panel.settings",
          "api.v2.users.profile.edit",
          "a.b.c.d.e.f.g",
        ];

        validDottedRoutes.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).not.toThrow();
        });
      });
    });

    describe("Segment pattern validation", () => {
      it("should accept segments starting with letter", () => {
        const validSegments = [
          "users",
          "Profile",
          "adminPanel",
          "api_v2",
          "test-route",
          "mixed_123-test",
          "a",
          "Z",
        ];

        validSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).not.toThrow();
        });
      });

      it("should accept segments starting with underscore", () => {
        const validSegments = [
          "_private",
          "_123",
          "_test_route",
          "__double",
          "_",
        ];

        validSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).not.toThrow();
        });
      });

      it("should accept segments with letters, numbers, underscores, and hyphens", () => {
        const validSegments = [
          "user123",
          "test_route",
          "api-v2",
          "mixed_123-test",
          "UPPER_CASE",
          "camelCase",
          "snake_case",
          "kebab-case",
          "Mix3d_Cas3-styl3",
        ];

        validSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).not.toThrow();
        });
      });

      it("should throw for segments starting with number", () => {
        const invalidSegments = ["123", "1test", "999users"];

        invalidSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(TypeError);
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(/Invalid route name/);
        });
      });

      it("should throw for segments starting with hyphen", () => {
        const invalidSegments = ["-test", "-123", "--double"];

        invalidSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(TypeError);
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(/Invalid route name/);
        });
      });

      it("should throw for segments with special characters", () => {
        const invalidSegments = [
          "test@route",
          "user#123",
          "admin$panel",
          "api%v2",
          "test&route",
          "user*profile",
          "admin+panel",
          "test=route",
          "user[0]",
          "admin{panel}",
          "test route", // space
          "user\ttab",
          "admin\nnewline",
        ];

        invalidSegments.forEach((segment) => {
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(TypeError);
          expect(() => {
            judgeName(segment, methodName);
          }).toThrow(/Invalid route name/);
        });
      });
    });

    describe("Complex route validation", () => {
      it("should validate each segment in dotted paths", () => {
        const invalidRoutes = [
          "users.123profile", // second segment starts with number
          "admin.panel.-settings", // third segment starts with hyphen
          "api.v2.user@profile", // third segment has special char
          "test.route.with space", // segment with space
          "valid.invalid#.valid", // middle segment has special char
        ];

        invalidRoutes.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(TypeError);
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(/Invalid route name/);
        });
      });

      it("should accept valid complex routes", () => {
        const validRoutes = [
          "users.profile.settings",
          "api.v2.users.profile",
          "admin_panel.users_management.permissions",
          "_private.api._internal.v2",
          "a.b.c.d.e.f.g.h.i.j.k.l.m.n.o.p",
          "CamelCase.snake_case.kebab-case.Mixed_Style-123",
        ];

        validRoutes.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).not.toThrow();
        });
      });
    });

    describe("Edge cases", () => {
      it("should handle routes at boundary of MAX_ROUTE_NAME_LENGTH", () => {
        // Route with 9999 characters (just under limit)
        const almostMaxRoute = "a".repeat(9999);

        expect(() => {
          judgeName(almostMaxRoute, methodName);
        }).not.toThrow();

        // Route with exactly 10000 characters
        const exactMaxRoute = "a".repeat(10_000);

        expect(() => {
          judgeName(exactMaxRoute, methodName);
        }).not.toThrow();

        // Route with 10001 characters (just over limit)
        const overMaxRoute = "a".repeat(10_001);

        expect(() => {
          judgeName(overMaxRoute, methodName);
        }).toThrow("exceeds maximum length");
      });

      it("should handle single character routes", () => {
        const validSingleChars = ["a", "Z", "_"];

        validSingleChars.forEach((char) => {
          expect(() => {
            judgeName(char, methodName);
          }).not.toThrow();
        });

        const invalidSingleChars = ["1", "-", "@", " ", "."];

        invalidSingleChars.forEach((char) => {
          expect(() => {
            judgeName(char, methodName);
          }).toThrow();
        });
      });

      it("should accept empty string as special root node case", () => {
        expect(() => {
          judgeName("", methodName);
        }).not.toThrow();

        // Empty string should be treated as string after validation
        const value: unknown = "";

        expect(() => {
          judgeName(value, methodName);
        }).not.toThrow();
      });

      it("should handle Unicode characters", () => {
        const unicodeRoutes = [
          "тест", // Cyrillic
          "测试", // Chinese
          "العربية", // Arabic
          "🚀", // Emoji
          "café", // Accented Latin
        ];

        unicodeRoutes.forEach((route) => {
          expect(() => {
            judgeName(route, methodName);
          }).toThrow(/Invalid route name/);
        });
      });

      it("should preserve error message method name", () => {
        const customMethodName = "canNavigateTo";

        expect(() => {
          judgeName(123, customMethodName);
        }).toThrow(`[router.${customMethodName}] Route name must be a string`);

        expect(() => {
          judgeName(" ".repeat(3), customMethodName);
        }).toThrow(
          `[router.${customMethodName}] Route name cannot contain only whitespace`,
        );

        expect(() => {
          judgeName("123invalid", customMethodName);
        }).toThrow(`[router.${customMethodName}] Invalid route name`);
      });
    });
  });
});
