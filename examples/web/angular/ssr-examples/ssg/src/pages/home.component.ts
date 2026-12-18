import { Component } from "@angular/core";

@Component({
  selector: "home-page",
  template: `
    <div data-testid="home-page">
      <h1>Welcome</h1>
      <p>
        Real-Router SSG example with Angular and an in-process
        AngularNodeAppEngine.
      </p>
    </div>
  `,
})
export class HomeComponent {}
